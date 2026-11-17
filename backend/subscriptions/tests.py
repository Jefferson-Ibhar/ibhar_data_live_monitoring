import datetime as dt
import json
import os
import socket
import ssl
import tempfile
import threading
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from cryptography import x509
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone

from . import providers
from .crypto import CredentialsUnreadable
from .models import ServiceSubscription, SubscriptionAlert, SubscriptionReading
from .providers import ProviderError, _parse_datetime, get_provider
from .services import (
    burn_rate_per_day, ensure_default_services, evaluate, refresh_all, refresh_subscription, scrub,
)

ADMIN_ENV = {'SUBSCRIPTIONS_ADMIN_KEY': 'test-admin-key', 'SUBSCRIPTIONS_ENCRYPTION_KEY': Fernet.generate_key().decode()}
ADMIN = {'HTTP_X_ADMIN_KEY': 'test-admin-key'}


def patch_env(**extra):
    return mock.patch.dict(os.environ, {**ADMIN_ENV, **extra})


def clear_alert_cache():
    """The alerts endpoint caches for 60 s; tests that change data directly must start from a cold cache."""
    from . import services
    services._alerts_cache['value'] = None


class EvaluateTests(TestCase):
    def setUp(self):
        ensure_default_services()
        self.sub = ServiceSubscription.objects.get(service='zoho_mail')

    def test_expiry_levels(self):
        now = timezone.now()
        for days, expected in [(60, 'ok'), (20, 'warning'), (1, 'critical'), (-2, 'expired')]:
            self.sub.expires_at = now + timedelta(days=days, hours=1)
            self.assertEqual(evaluate(self.sub)['severity'], expected, days)

    def test_default_is_critical_two_days_before_expiry_repeating_every_six_hours(self):
        self.assertEqual((self.sub.expiry_critical_days, self.sub.alert_repeat_hours), (2, 6))

    def test_unknown_when_nothing_recorded(self):
        self.assertEqual(evaluate(self.sub)['severity'], 'unknown')

    def test_balance_threshold(self):
        sub = ServiceSubscription.objects.get(service='gupshup')
        sub.balance, sub.balance_warning, sub.balance_critical = Decimal('400'), Decimal('1000'), Decimal('500')
        self.assertEqual(evaluate(sub)['severity'], 'critical')

    def test_burn_rate_runway_ignores_topups(self):
        sub = ServiceSubscription.objects.get(service='gupshup')
        now = timezone.now()
        for hours_ago, bal in [(48, 1000), (24, 800), (12, 5000), (0, 4800)]:  # 5000 = top-up
            SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(hours=hours_ago), balance=Decimal(bal))
        sub.balance = Decimal('4800')
        self.assertEqual(burn_rate_per_day(sub), Decimal('200.00'))
        self.assertAlmostEqual(evaluate(sub)['runway_days'], 24.0, places=0)

    def test_seats_full_warns(self):
        self.sub.expires_at = timezone.now() + timedelta(days=200)
        self.sub.seats_total = self.sub.seats_used = 10
        self.assertEqual(evaluate(self.sub)['severity'], 'warning')

    def test_critical_alert_key_changes_every_repeat_window_but_warnings_do_not(self):
        base = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
        self.sub.expires_at = base + timedelta(days=1)  # critical (within 2 days)
        keys = []
        for hours in (1, 5, 7, 13):  # windows: 0-6h, 0-6h, 6-12h, 12-18h
            with mock.patch('subscriptions.services.timezone.now', return_value=base + timedelta(hours=hours)):
                keys.append([i['marker'] for i in evaluate(self.sub)['issues'] if i['level'] == 'critical'][0])
        self.assertEqual(keys[0], keys[1])
        self.assertEqual(len(set(keys)), 3)
        # "repeat 0" = raise once
        self.sub.alert_repeat_hours = 0
        with mock.patch('subscriptions.services.timezone.now', return_value=base + timedelta(hours=1)):
            first = evaluate(self.sub)['issues'][0]['marker']
        with mock.patch('subscriptions.services.timezone.now', return_value=base + timedelta(hours=13)):
            self.assertEqual(evaluate(self.sub)['issues'][0]['marker'], first)
        # a warning (20 days out) never repeats
        self.sub.alert_repeat_hours = 6
        self.sub.expires_at = base + timedelta(days=20)
        with mock.patch('subscriptions.services.timezone.now', return_value=base + timedelta(hours=1)):
            warn1 = evaluate(self.sub)['issues'][0]['marker']
        with mock.patch('subscriptions.services.timezone.now', return_value=base + timedelta(hours=13)):
            self.assertEqual(evaluate(self.sub)['issues'][0]['marker'], warn1)


class CryptoTests(TestCase):
    def test_credentials_are_encrypted_at_rest_and_round_trip(self):
        with patch_env():
            sub = ServiceSubscription.objects.create(service='f2s', display_name='F', provider='fast2sms', category='sms')
            sub.set_credentials({'api_key': 'SUPER-SECRET-VALUE'})
            sub.save()
            raw = ServiceSubscription.objects.get(pk=sub.pk).credentials_encrypted
            self.assertNotIn('SUPER-SECRET-VALUE', raw)
            self.assertEqual(ServiceSubscription.objects.get(pk=sub.pk).get_credentials(), {'api_key': 'SUPER-SECRET-VALUE'})

    def test_wrong_key_is_reported_not_crashed(self):
        sub = ServiceSubscription.objects.create(service='f2s', display_name='F', provider='fast2sms', category='sms')
        with patch_env():
            sub.set_credentials({'api_key': 'abcd1234'})
        with patch_env(SUBSCRIPTIONS_ENCRYPTION_KEY=Fernet.generate_key().decode()):
            with self.assertRaises(CredentialsUnreadable):
                sub.get_credentials()
            refresh_subscription(sub)
        self.assertEqual(sub.last_status, 'error')
        self.assertIn('Re-enter the credentials', sub.last_error)


class ProviderTests(TestCase):
    def test_catalog_is_consistent(self):
        keys = [p.key for p in providers._CATALOG]
        self.assertEqual(len(keys), len(set(keys)))
        for p in providers._CATALOG:
            self.assertTrue(set(p.categories) <= set(providers.CATEGORY_LABELS), p.key)
            self.assertEqual(p.manual, p.fetch is None)
            names = [f.name for f in p.fields]
            self.assertEqual(len(names), len(set(names)), p.key)
        for wanted in ('gupshup', 'kaleyra', 'exotel', 'telesign', 'zoho_mail', 'microsoft_365', 'read_ai', 'manual_other'):
            self.assertIn(wanted, keys)
        sms = {p.key for p in providers._CATALOG if 'sms' in p.categories}
        self.assertTrue({'gupshup', 'kaleyra', 'exotel', 'telesign'} <= sms)

    def test_parse_datetime_variants(self):
        self.assertEqual(_parse_datetime(1893456000000).year, 2030)
        self.assertEqual(_parse_datetime('2030-01-01T00:00:00Z').year, 2030)
        self.assertEqual(_parse_datetime('31/12/2030').month, 12)
        self.assertIsNone(_parse_datetime(''))

    def _run(self, key, creds, response):
        with mock.patch('subscriptions.providers._http', return_value=response) as http:
            return get_provider(key).fetch(providers.resolve_credentials(get_provider(key), creds)), http

    def test_twilio_exotel_plivo_vonage_fast2sms_gupshup(self):
        out, http = self._run('twilio', {'account_sid': 'ACxxx', 'auth_token': 't'}, {'balance': '12.50', 'currency': 'USD'})
        self.assertEqual((out['balance'], out['balance_unit']), (Decimal('12.50'), 'USD'))
        self.assertEqual(http.call_args.kwargs['auth'], ('ACxxx', 't'))
        out, http = self._run('exotel', {'account_sid': 'ib', 'api_key': 'k', 'api_token': 't', 'region': 'api.in.exotel.com'},
                              {'Account': {'BalanceData': {'Balance': '830.2', 'Currency': 'INR', 'PricingPlan': 'Std'}}})
        self.assertEqual((out['balance'], out['plan']), (Decimal('830.2'), 'Std'))
        self.assertIn('api.in.exotel.com/v1/Accounts/ib/Balance.json', http.call_args.args[1])
        out, _ = self._run('plivo', {'auth_id': 'MA1', 'auth_token': 't'}, {'cash_credits': '7.0', 'billing_mode': 'prepaid'})
        self.assertEqual((out['balance'], out['plan']), (Decimal('7.0'), 'prepaid'))
        out, _ = self._run('vonage', {'api_key': 'k', 'api_secret': 's'}, {'value': 3.4, 'autoReload': False})
        self.assertEqual((out['balance'], out['balance_unit']), (Decimal('3.4'), 'EUR'))
        out, _ = self._run('fast2sms', {'api_key': 'k'}, {'return': True, 'wallet': '455.5', 'sms_count': 1000})
        self.assertEqual((out['balance'], out['balance_unit']), (Decimal('455.5'), 'INR'))
        out, _ = self._run('gupshup', {'app_id': 'a', 'app_token': 't'}, {'walletResponse': {'currentBalance': 88.4, 'currency': 'USD'}})
        self.assertEqual(out['balance'], Decimal('88.4'))

    def test_missing_balance_is_a_readable_error(self):
        with self.assertRaises(ProviderError):
            self._run('twilio', {'account_sid': 'AC', 'auth_token': 't'}, {'status': 'weird'})

    def test_infobip_only_talks_to_infobip_hosts(self):
        with self.assertRaises(ProviderError):
            self._run('infobip', {'base_url': 'https://evil.example.com', 'api_key': 'k'}, {'balance': 1})
        out, http = self._run('infobip', {'base_url': 'abc12.api.infobip.com', 'api_key': 'k'}, {'balance': 9.5, 'currency': 'EUR'})
        self.assertEqual(out['balance'], Decimal('9.5'))
        self.assertEqual(http.call_args.args[1], 'https://abc12.api.infobip.com/account/1/balance')

    def test_zoho_and_microsoft(self):
        responses = [{'access_token': 'tok'}, {'data': {'PLANNAME': 'Premium', 'expiryTime': '1893456000000', 'ALLOTEDUSER': '40'}}]
        with mock.patch('subscriptions.providers._http', side_effect=responses):
            out = get_provider('zoho_mail').fetch(providers.resolve_credentials(get_provider('zoho_mail'), {
                'zoid': '1', 'client_id': 'c', 'client_secret': 's', 'refresh_token': 'r'}))
        self.assertEqual((out['plan'], out['expires_at'].year, out['seats_total']), ('Premium', 2030, 40))

        subs = {'value': [
            {'skuId': 'a', 'skuPartNumber': 'O365_BUSINESS_PREMIUM', 'status': 'Enabled', 'totalLicenses': 25,
             'nextLifecycleDateTime': '2030-06-01T00:00:00Z'},
            {'skuId': 'b', 'skuPartNumber': 'POWER_BI_PRO', 'status': 'Enabled', 'totalLicenses': 3,
             'nextLifecycleDateTime': '2029-01-01T00:00:00Z'}]}
        with mock.patch('subscriptions.providers._http',
                        side_effect=[{'access_token': 't'}, subs, {'value': [{'skuId': 'a', 'consumedUnits': 21}]}]):
            out = get_provider('microsoft_365').fetch(providers.resolve_credentials(get_provider('microsoft_365'), {
                'tenant_id': 't', 'client_id': 'c', 'client_secret': 's'}))
        self.assertEqual((out['seats_total'], out['seats_used'], out['expires_at'].year), (25, 21, 2030))

    def test_legacy_env_variables_still_fill_credentials(self):
        with mock.patch.dict(os.environ, {'GUPSHUP_APP_ID': 'env-app', 'GUPSHUP_APP_TOKEN': 'env-token'}):
            creds = providers.resolve_credentials(get_provider('gupshup'), {})
        self.assertEqual(creds, {'app_id': 'env-app', 'app_token': 'env-token'})

    def test_error_messages_never_contain_credentials(self):
        self.assertEqual(scrub('401 for https://x/y?key=SECRET123', {'api_key': 'SECRET123'}), '401 for https://x/y?key=***')

    def test_ssl_certificate_expiry_is_read_even_for_an_expired_certificate(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'localhost'), x509.NameAttribute(NameOID.ORGANIZATION_NAME, 'Test CA')])
        expired = dt.datetime(2020, 1, 2, tzinfo=dt.timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(expired - timedelta(days=90))
                .not_valid_after(expired).sign(key, hashes.SHA256()))
        with tempfile.TemporaryDirectory() as tmp:
            cert_path, key_path = os.path.join(tmp, 'c.pem'), os.path.join(tmp, 'k.pem')
            with open(cert_path, 'wb') as f:
                f.write(cert.public_bytes(serialization.Encoding.PEM))
            with open(key_path, 'wb') as f:
                f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                                          serialization.NoEncryption()))
            server_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            server_ctx.load_cert_chain(cert_path, key_path)
            listener = socket.socket()
            listener.bind(('127.0.0.1', 0))
            listener.listen(1)
            port = listener.getsockname()[1]

            def serve():
                conn, _ = listener.accept()
                try:
                    server_ctx.wrap_socket(conn, server_side=True).close()
                except OSError:
                    pass

            threading.Thread(target=serve, daemon=True).start()
            out = get_provider('ssl_cert').fetch({'host': '127.0.0.1', 'port': str(port)})
            listener.close()
        self.assertEqual(out['expires_at'], expired)
        self.assertIn('Test CA', out['plan'])
        sub = ServiceSubscription.objects.create(service='s', display_name='s', expires_at=out['expires_at'])
        self.assertEqual(evaluate(sub)['severity'], 'expired')


class ApiTests(TestCase):
    def setUp(self):
        clear_alert_cache()
        ensure_default_services()

    def _post(self, url, body, admin=True):
        return self.client.post(url, data=json.dumps(body), content_type='application/json', **(ADMIN if admin else {}))

    def _patch(self, slug, body, admin=True):
        return self.client.patch(reverse('subscriptions:update', args=[slug]), data=json.dumps(body),
                                 content_type='application/json', **(ADMIN if admin else {}))

    def test_catalog_endpoint(self):
        data = self.client.get(reverse('subscriptions:catalog')).json()
        self.assertTrue(any(c['key'] == 'sms' for c in data['categories']))
        exotel = next(p for p in data['providers'] if p['key'] == 'exotel')
        self.assertEqual([f['name'] for f in exotel['fields']], ['account_sid', 'api_key', 'api_token', 'region'])
        self.assertNotIn('fetch', exotel)

    def test_list_shows_the_four_seeded_services(self):
        data = self.client.get(reverse('subscriptions:list')).json()['data']
        self.assertEqual({i['service'] for i in data}, {'gupshup', 'zoho_mail', 'ms_teams', 'read_ai'})
        zoho = next(i for i in data if i['service'] == 'zoho_mail')
        self.assertEqual((zoho['provider'], zoho['category']), ('zoho_mail', 'email_business'))

    def test_editing_is_open_by_default(self):
        with mock.patch.dict(os.environ, {'SUBSCRIPTIONS_ADMIN_KEY': '', 'SUBSCRIPTIONS_ENCRYPTION_KEY': ADMIN_ENV['SUBSCRIPTIONS_ENCRYPTION_KEY']}):
            self.assertEqual(self._patch('read_ai', {'plan': 'Pro'}, admin=False).status_code, 200)
            self.assertEqual(self._post(reverse('subscriptions:list'), {'provider': 'kaleyra'}, admin=False).status_code, 201)
            check = self.client.get(reverse('subscriptions:admin-check'))
            self.assertEqual((check.status_code, check.json()['gated']), (200, False))
        self.assertEqual(ServiceSubscription.objects.get(service='read_ai').plan, 'Pro')

    def test_optional_admin_key_gate_when_configured(self):
        with patch_env():
            self.assertEqual(self._patch('read_ai', {'plan': 'Pro'}, admin=False).status_code, 401)
            res = self.client.patch(reverse('subscriptions:update', args=['read_ai']), data='{"plan":"Pro"}',
                                    content_type='application/json', HTTP_X_ADMIN_KEY='wrong')
            self.assertEqual(res.status_code, 401)
            self.assertEqual(self._post(reverse('subscriptions:list'), {'provider': 'fast2sms'}, admin=False).status_code, 401)
            self.assertEqual(self._post(reverse('subscriptions:test'), {'provider': 'fast2sms'}, admin=False).status_code, 401)
            self.assertEqual(self.client.delete(reverse('subscriptions:update', args=['read_ai'])).status_code, 401)
            self.assertEqual(self.client.get(reverse('subscriptions:admin-check')).status_code, 401)
            ok = self.client.get(reverse('subscriptions:admin-check'), **ADMIN)
            self.assertEqual((ok.status_code, ok.json()['gated']), (200, True))
        self.assertEqual(ServiceSubscription.objects.get(service='read_ai').plan, '')

    def test_add_service_with_credentials_stores_them_encrypted_and_never_returns_them(self):
        with patch_env(), mock.patch('subscriptions.providers._http', return_value={'return': True, 'wallet': '900.5'}):
            res = self._post(reverse('subscriptions:list'), {
                'provider': 'fast2sms', 'display_name': 'Fast2SMS - OTP', 'category': 'sms',
                'credentials': {'api_key': 'KEY-VALUE-123'}, 'balance_warning': 1000, 'balance_critical': 300})
            self.assertEqual(res.status_code, 201)
            body = res.json()['data']
            self.assertNotIn('KEY-VALUE-123', res.content.decode())
            self.assertNotIn('KEY-VALUE-123', self.client.get(reverse('subscriptions:list') + '?all=1').content.decode())
            self.assertEqual((body['balance'], body['source'], body['last_status']), (900.5, 'api', 'ok'))
            self.assertEqual(body['severity'], 'warning')  # 900.5 <= warning limit 1000
            api_key = next(f for f in body['credentials']['fields'] if f['name'] == 'api_key')
            self.assertEqual((api_key['set'], api_key['value']), (True, ''))
            sub = ServiceSubscription.objects.get(service=body['service'])
            self.assertNotIn('KEY-VALUE-123', sub.credentials_encrypted)
            self.assertEqual(sub.get_credentials(), {'api_key': 'KEY-VALUE-123'})
            # a second account of the same provider gets its own entry
            with mock.patch('subscriptions.providers._http', return_value={'wallet': '5'}):
                second = self._post(reverse('subscriptions:list'), {'provider': 'fast2sms', 'credentials': {'api_key': 'OTHER-KEY-9'}})
            self.assertNotEqual(second.json()['data']['service'], body['service'])

    def test_date_only_expiry_means_end_of_that_day_in_india_time(self):
        with patch_env():
            res = self._patch('read_ai', {'expires_at': '2030-03-01'})
            moment = dt.datetime.fromisoformat(res.json()['data']['expires_at'])
            self.assertEqual(moment, dt.datetime(2030, 3, 1, 18, 29, 59, tzinfo=dt.timezone.utc))  # 23:59:59 IST
            self.assertEqual(self._patch('read_ai', {'expires_at': '2030-02-31'}).status_code, 400)
            full = self._patch('read_ai', {'expires_at': '2030-03-01T10:00:00Z'}).json()['data']['expires_at']
            self.assertEqual(dt.datetime.fromisoformat(full), dt.datetime(2030, 3, 1, 10, 0, tzinfo=dt.timezone.utc))  # as given
        # "expires tomorrow" is still ~1.5+ days away, not "0 days": the plan lasts through its last day
        with patch_env():
            tomorrow = (timezone.now() + timedelta(days=1)).date().isoformat()
            self._patch('read_ai', {'expires_at': tomorrow})
        self.assertGreater(evaluate(ServiceSubscription.objects.get(service='read_ai'))['days_left'], 0.5)

    def test_manual_provider_and_validation(self):
        with patch_env():
            ok = self._post(reverse('subscriptions:list'), {'provider': 'kaleyra', 'category': 'sms', 'expires_at': '2030-03-01',
                                                          'balance': 1500, 'balance_unit': 'INR'})
            self.assertEqual(ok.status_code, 201)
            self.assertEqual(ok.json()['data']['source'], 'manual')
            self.assertEqual(self._post(reverse('subscriptions:list'), {'provider': 'nope'}).status_code, 400)
            self.assertEqual(self._post(reverse('subscriptions:list'), {'provider': 'kaleyra', 'category': 'ai_tools'}).status_code, 400)
            self.assertEqual(self._patch('read_ai', {'vendor_url': 'javascript:alert(1)'}).status_code, 400)
            self.assertEqual(self._patch('read_ai', {'expires_at': 'soon'}).status_code, 400)
            self.assertEqual(self._patch('read_ai', {'credentials': {'bogus': 'x'}}).status_code, 400)
            self.assertEqual(self._patch('read_ai', {'expiry_critical_days': ''}).status_code, 400)
            self.assertEqual(self._patch('nope', {}).status_code, 404)

    def test_hiding_a_service_removes_it_from_the_page_refresh_and_alerts(self):
        with patch_env():
            self._patch('read_ai', {'expires_at': (timezone.now() + timedelta(days=1)).date().isoformat()})
            alerts = self.client.get(reverse('subscriptions:alerts')).json()['alerts']
            self.assertTrue(any(a['service'] == 'read_ai' for a in alerts))
            self._patch('read_ai', {'is_monitored': False})
            self.assertFalse(any(a['service'] == 'read_ai' for a in self.client.get(reverse('subscriptions:alerts')).json()['alerts']))
            self.assertNotIn('read_ai', {i['service'] for i in self.client.get(reverse('subscriptions:list')).json()['data']})
            self.assertIn('read_ai', {i['service'] for i in self.client.get(reverse('subscriptions:list') + '?all=1').json()['data']})
            with mock.patch('subscriptions.services.refresh_subscription') as refresh:
                refresh_all(force=True)
            self.assertNotIn('read_ai', [c.args[0].service for c in refresh.call_args_list])

    def test_blank_credential_keeps_the_stored_one_and_clear_removes_it(self):
        with patch_env():
            with mock.patch('subscriptions.providers._http', return_value={'balance': '10'}):
                slug = self._post(reverse('subscriptions:list'), {'provider': 'twilio',
                                  'credentials': {'account_sid': 'ACabc', 'auth_token': 'TOKEN-1'}}).json()['data']['service']
                self._patch(slug, {'credentials': {'account_sid': 'ACabc', 'auth_token': ''}, 'display_name': 'Twilio main'})
            self.assertEqual(ServiceSubscription.objects.get(service=slug).get_credentials()['auth_token'], 'TOKEN-1')
            self._patch(slug, {'clear_credentials': True})
            self.assertEqual(ServiceSubscription.objects.get(service=slug).get_credentials(), {})

    def test_test_connection_does_not_save_and_never_echoes_secrets(self):
        with patch_env():
            before = ServiceSubscription.objects.count()
            with mock.patch('subscriptions.providers._http', return_value={'balance': '3.25', 'currency': 'USD'}):
                res = self._post(reverse('subscriptions:test'), {'provider': 'twilio',
                                 'credentials': {'account_sid': 'ACxyz', 'auth_token': 'TOPSECRET'}}).json()
            self.assertEqual((res['success'], res['result']['balance']), (True, 3.25))
            self.assertEqual(ServiceSubscription.objects.count(), before)
            with mock.patch('subscriptions.providers._http', side_effect=ProviderError('rejected TOPSECRET')):
                res = self._post(reverse('subscriptions:test'), {'provider': 'twilio',
                                 'credentials': {'account_sid': 'ACxyz', 'auth_token': 'TOPSECRET'}}).json()
            self.assertFalse(res['success'])
            self.assertNotIn('TOPSECRET', json.dumps(res))
            self.assertIn('Missing', self._post(reverse('subscriptions:test'), {'provider': 'twilio', 'credentials': {}}).json()['error'])
            self.assertFalse(self._post(reverse('subscriptions:test'), {'provider': 'read_ai'}).json()['success'])

    def test_delete_removes_service_readings_and_alerts(self):
        with patch_env():
            self._patch('read_ai', {'expires_at': (timezone.now() + timedelta(days=1)).date().isoformat(), 'balance': 5})
            self.client.get(reverse('subscriptions:alerts'))
            self.assertTrue(SubscriptionAlert.objects.filter(service='read_ai').exists())
            self.assertEqual(self.client.delete(reverse('subscriptions:update', args=['read_ai']), **ADMIN).status_code, 200)
        self.assertFalse(ServiceSubscription.objects.filter(service='read_ai').exists())
        self.assertFalse(SubscriptionAlert.objects.filter(service='read_ai').exists())
        self.assertFalse(SubscriptionReading.objects.filter(subscription__service='read_ai').exists())

    def test_refresh_endpoint_has_a_cooldown(self):
        from . import views
        views._last_forced_refresh = 0.0
        with mock.patch('subscriptions.views.refresh_all') as refresh:
            self.client.post(reverse('subscriptions:refresh'))
            self.client.post(reverse('subscriptions:refresh'))
        self.assertEqual(refresh.call_count, 1)


class AlertTests(TestCase):
    def setUp(self):
        clear_alert_cache()
        ensure_default_services()
        self.zoho = ServiceSubscription.objects.get(service='zoho_mail')

    def _alerts(self):
        clear_alert_cache()  # these tests edit the database directly, as if the 60 s cache had expired
        return self.client.get(reverse('subscriptions:alerts')).json()['alerts']

    def test_no_alerts_when_healthy_or_not_set_up(self):
        self.assertEqual(self._alerts(), [])
        self.zoho.expires_at = timezone.now() + timedelta(days=200)
        self.zoho.save()
        self.assertEqual(self._alerts(), [])

    def test_expiry_alert_escalates_with_new_key_and_keeps_first_seen(self):
        self.zoho.expires_at = timezone.now() + timedelta(days=20, hours=1)
        self.zoho.save()
        first = self._alerts()
        self.assertEqual((len(first), first[0]['severity']), (1, 'WARNING'))
        self.assertTrue(first[0]['id'].startswith('sub-alert-zoho_mail-expiry-warning-'))
        self.assertEqual(self._alerts()[0]['timestamp'], first[0]['timestamp'])
        self.zoho.expires_at = timezone.now() + timedelta(days=1, hours=1)
        self.zoho.save()
        escalated = self._alerts()
        self.assertEqual(escalated[0]['severity'], 'CRITICAL')
        self.assertNotEqual(escalated[0]['id'], first[0]['id'])

    def test_critical_alert_comes_back_every_six_hours_even_after_acknowledging(self):
        base = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        self.zoho.expires_at = base + timedelta(days=1, hours=12)  # 1.5 days away: inside the 2-day window
        self.zoho.save()
        ids = []
        for hours in (1, 3, 7, 13, 19):
            with mock.patch('subscriptions.services.timezone.now', return_value=base + timedelta(hours=hours)):
                ids.append(self._alerts()[0]['id'])
        self.assertEqual(ids[0], ids[1])             # same 6-hour window: one alert (acknowledging it keeps it quiet)
        self.assertEqual(len(set(ids)), 4)           # 0-6h, 6-12h, 12-18h, 18-24h
        self.assertGreaterEqual(SubscriptionAlert.objects.filter(service='zoho_mail').count(), 4)

    def test_renewal_changes_key_and_clears_alert(self):
        self.zoho.expires_at = timezone.now() + timedelta(days=1, hours=1)
        self.zoho.save()
        self.assertEqual(len(self._alerts()), 1)
        self.zoho.expires_at = timezone.now() + timedelta(days=366)
        self.zoho.save()
        self.assertEqual(self._alerts(), [])

    def test_balance_alert_rekeys_after_topup(self):
        sub = ServiceSubscription.objects.get(service='gupshup')
        sub.balance, sub.balance_critical, sub.alert_repeat_hours = Decimal('100'), Decimal('500'), 0
        sub.save()
        now = timezone.now()
        SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(days=10), balance=Decimal('900'))
        SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(days=9), balance=Decimal('100'))
        before = [a for a in self._alerts() if a['kind'] == 'balance'][0]['id']
        SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(days=5), balance=Decimal('2000'))
        SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(days=1), balance=Decimal('100'))
        after = [a for a in self._alerts() if a['kind'] == 'balance'][0]['id']
        self.assertNotEqual(before, after)

    def test_failing_api_check_raises_alert(self):
        self.zoho.last_status = ServiceSubscription.STATUS_ERROR
        self.zoho.last_error = 'invalid_grant'
        self.zoho.last_checked_at = timezone.now()
        self.zoho.expires_at = timezone.now() + timedelta(days=300)
        self.zoho.save()
        alerts = self._alerts()
        self.assertEqual([a['kind'] for a in alerts], ['api_error'])
        self.assertIn('invalid_grant', alerts[0]['message'])
        self.assertEqual(evaluate(self.zoho)['severity'], 'ok')

    def test_alerts_endpoint_makes_no_vendor_calls(self):
        with mock.patch('subscriptions.providers._http') as http:
            self._alerts()
        http.assert_not_called()


class QueryCostTests(TestCase):
    """Every query is a network round trip to Supabase (~100+ ms): cost must not grow with the number of services."""

    def setUp(self):
        clear_alert_cache()
        self._created = 0

    def _make_services(self, n):
        now = timezone.now()
        for _ in range(n):
            i, self._created = self._created, self._created + 1
            sub = ServiceSubscription.objects.create(service=f'svc-{i}', display_name=f'S{i}', provider='manual_other',
                                                     balance=Decimal('100'), balance_critical=Decimal('500'), alert_repeat_hours=6,
                                                     last_checked_at=now)  # steady state: nothing is stale
            SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(days=2), balance=Decimal('300'))
            SubscriptionReading.objects.create(subscription=sub, recorded_at=now - timedelta(days=1), balance=Decimal('100'))

    def _count(self, fn):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        with CaptureQueriesContext(connection) as ctx:
            fn()
        return len(ctx)

    def test_alert_check_uses_a_fixed_number_of_queries(self):
        from .services import sync_alerts
        self._make_services(2)
        sync_alerts()  # create the alert rows
        few = self._count(sync_alerts)
        self._make_services(12)
        sync_alerts()
        many = self._count(sync_alerts)
        self.assertEqual(few, many)       # 14 services cost exactly as many queries as 2
        self.assertLessEqual(many, 4)

    def test_cached_alert_check_costs_nothing_and_edits_show_immediately(self):
        from .services import sync_alerts
        self._make_services(3)
        sync_alerts()
        self.assertEqual(self._count(lambda: sync_alerts(use_cache=True)), 0)
        with patch_env():
            res = self.client.delete(reverse('subscriptions:update', args=['svc-0']), **ADMIN)
            self.assertEqual(res.status_code, 200)
        self.assertNotIn('svc-0', {a['service'] for a in sync_alerts(use_cache=True)})

    def test_list_endpoint_query_count_does_not_grow_with_services(self):
        self._make_services(2)
        url = reverse('subscriptions:list')
        self.client.get(url)  # warm-up: the first load refreshes the never-checked default services once
        few = self._count(lambda: self.client.get(url))
        self._make_services(10)
        self.assertEqual(self._count(lambda: self.client.get(url)), few)  # 12 services cost the same as 2


class RouterTests(TestCase):
    def setUp(self):
        from alert_store import routers
        routers._ready_cache.clear()
        self.addCleanup(routers._ready_cache.clear)

    def test_default_routes_aws_and_subscriptions_and_env_can_change_it(self):
        from alert_store.routers import routed_apps
        from django.conf import settings
        self.assertEqual(settings.SUPABASE_APPS, ['aws_costs', 'subscriptions'])
        with self.settings(SUPABASE_APPS=[]):
            self.assertEqual(routed_apps(), {'alert_store'})
        with self.settings(SUPABASE_APPS=['aws_costs', 'bogus', 'subscriptions']):
            self.assertEqual(routed_apps(), {'alert_store', 'aws_costs', 'subscriptions'})

    def test_tables_are_created_in_both_databases(self):
        from alert_store.routers import AlertStoreRouter
        router = AlertStoreRouter()
        with mock.patch('alert_store.routers._alerts_alias', return_value='alerts'):
            for app in ('aws_costs', 'subscriptions'):
                self.assertTrue(router.allow_migrate('default', app))
                self.assertTrue(router.allow_migrate('alerts', app))
            self.assertFalse(router.allow_migrate('alerts', 'hospitals'))
            self.assertTrue(router.allow_migrate('alerts', 'alert_store'))
            self.assertFalse(router.allow_migrate('default', 'alert_store'))

    def test_aws_uses_supabase_only_when_ready_else_falls_back(self):
        from alert_store.routers import AlertStoreRouter
        from aws_costs.models import AwsCostSnapshot
        router = AlertStoreRouter()
        with mock.patch('alert_store.routers._alerts_alias', return_value='alerts'), self.settings(SUPABASE_APPS=['aws_costs']):
            with mock.patch('alert_store.routers.supabase_ready', return_value=True):
                self.assertEqual(router.db_for_write(AwsCostSnapshot), 'alerts')
                self.assertEqual(router.db_for_read(AwsCostSnapshot), 'alerts')
            with mock.patch('alert_store.routers.supabase_ready', return_value=False):
                self.assertEqual(router.db_for_write(AwsCostSnapshot), 'default')
                self.assertEqual(router.db_for_read(AwsCostSnapshot), 'default')
                from alert_store.models import LiveAlert
                self.assertEqual(router.db_for_read(LiveAlert), 'alerts')
            self.assertIsNone(router.db_for_read(ServiceSubscription))

    def test_supabase_ready_reports_unreachable_and_caches(self):
        from alert_store import routers
        broken = mock.MagicMock()
        broken.__getitem__.side_effect = Exception('password authentication failed')
        with mock.patch('alert_store.routers.connections', broken):
            self.assertFalse(routers.supabase_ready('aws_costs'))
            self.assertFalse(routers.supabase_ready('aws_costs'))
        self.assertEqual(broken.__getitem__.call_count, 2)
