"""
Provider catalog for the Subscriptions feature.

A provider declares (a) which credential fields the user must enter - the Settings form is generated from
that - and (b) optionally an adapter `fetch(creds)` that reads balance / expiry / licences from the vendor API.
Providers without an adapter are "manual": the user enters balance and expiry by hand.

Adapters return only the fields they know: plan, expires_at, balance, balance_unit, seats_total, seats_used, raw.
Anything not returned keeps its manually entered value.

Cost: none of these calls are billed by the vendors (rate limits only). Adapters marked verified=False rest on
community documentation and should be checked against a live account.
"""
import logging
import os
import socket
from dataclasses import dataclass
from datetime import datetime, timezone as dt_timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple
from urllib.parse import urlparse

import requests

logger = logging.getLogger(__name__)

HTTP_TIMEOUT = 20


class ProviderError(Exception):
    """A problem with the credentials, the vendor API or its response - message is safe to show to the user."""


class ProviderNotConfigured(ProviderError):
    pass


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def _env(name: str) -> str:
    return os.getenv(name, '').strip()


def _to_decimal(value: Any) -> Optional[Decimal]:
    if value is None or value == '':
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def _parse_datetime(value: Any) -> Optional[datetime]:
    """Accepts epoch seconds/milliseconds, ISO-8601 strings and a few common date formats."""
    if value in (None, '', 0, '0'):
        return None
    if isinstance(value, (int, float)) or (isinstance(value, str) and value.strip().isdigit()):
        num = float(value)
        if num > 1e12:  # epoch milliseconds
            num /= 1000.0
        return datetime.fromtimestamp(num, tz=dt_timezone.utc)
    text = str(value).strip()
    try:
        parsed = datetime.fromisoformat(text.replace('Z', '+00:00'))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=dt_timezone.utc)
    except ValueError:
        pass
    for fmt in ('%d/%m/%Y', '%m/%d/%Y', '%Y-%m-%d', '%d-%m-%Y', '%b %d, %Y', '%d %b %Y'):
        try:
            return datetime.strptime(text, fmt).replace(tzinfo=dt_timezone.utc)
        except ValueError:
            continue
    return None


def _find_keys(data: Any, needles: Iterable[str]):
    """Yield (key, value) pairs anywhere in nested JSON whose key contains a needle."""
    needles = [n.lower() for n in needles]
    if isinstance(data, dict):
        for key, value in data.items():
            if any(n in str(key).lower() for n in needles) and not isinstance(value, (dict, list)):
                yield key, value
            yield from _find_keys(value, needles)
    elif isinstance(data, list):
        for item in data:
            yield from _find_keys(item, needles)


def _http(method: str, url: str, **kwargs) -> Any:
    """One HTTP call returning parsed JSON; failures become readable ProviderErrors."""
    try:
        resp = requests.request(method, url, timeout=HTTP_TIMEOUT, **kwargs)
    except requests.RequestException as exc:
        raise ProviderError(f'Could not reach {urlparse(url).netloc}: {type(exc).__name__}') from exc
    if resp.status_code in (401, 403):
        raise ProviderError(f'{urlparse(url).netloc} rejected the credentials (HTTP {resp.status_code})')
    if resp.status_code == 404:
        raise ProviderError(f'{urlparse(url).netloc} returned 404 - check the account ID / region')
    if resp.status_code >= 400:
        raise ProviderError(f'{urlparse(url).netloc} returned HTTP {resp.status_code}')
    try:
        return resp.json()
    except ValueError as exc:
        raise ProviderError(f'{urlparse(url).netloc} did not return JSON') from exc


def _first_balance(data: Any, needles=('balance', 'credit')) -> Optional[Decimal]:
    for _, value in _find_keys(data, needles):
        dec = _to_decimal(value)
        if dec is not None:
            return dec
    return None


# --------------------------------------------------------------------------
# catalog types
# --------------------------------------------------------------------------
@dataclass(frozen=True)
class Field:
    name: str
    label: str
    secret: bool = True
    required: bool = True
    placeholder: str = ''
    options: Tuple[Tuple[str, str], ...] = ()
    default: str = ''
    env: str = ''  # legacy fallback: the same value may still come from backend/.env


@dataclass(frozen=True)
class Provider:
    key: str
    label: str
    categories: Tuple[str, ...]
    fields: Tuple[Field, ...] = ()
    fetch: Optional[Callable[[Dict[str, str]], Dict[str, Any]]] = None
    note: str = ''
    doc_url: str = ''
    verified: bool = True

    @property
    def manual(self) -> bool:
        return self.fetch is None


CATEGORIES: List[Tuple[str, str]] = [
    ('sms', 'SMS'),
    ('whatsapp', 'WhatsApp'),
    ('voice', 'Voice & telephony'),
    ('email_business', 'Business email'),
    ('email_transactional', 'Transactional email'),
    ('collaboration', 'Meetings & collaboration'),
    ('ai_tools', 'AI meeting assistants'),
    ('domains_ssl', 'Domains & SSL'),
    ('cloud', 'Cloud & developer tools'),
    ('other', 'Other'),
]
CATEGORY_LABELS = dict(CATEGORIES)


# --------------------------------------------------------------------------
# adapters
# --------------------------------------------------------------------------
def _gupshup(c):
    base = _env('GUPSHUP_PARTNER_BASE_URL') or 'https://partner.gupshup.io'
    data = _http('GET', f"{base.rstrip('/')}/partner/app/{c['app_id']}/wallet/balance",
                 headers={'Authorization': c['app_token']})
    wallet = data.get('walletResponse') or data.get('wallet') or data
    balance = _to_decimal(wallet.get('currentBalance', wallet.get('balance')))
    if balance is None:
        balance = _first_balance(data, ('balance',))
    if balance is None:
        raise ProviderError('Could not find the balance in the Gupshup response')
    return {'balance': balance, 'balance_unit': wallet.get('currency') or 'USD', 'raw': data}


def _exotel(c):
    data = _http('GET', f"https://{c['region']}/v1/Accounts/{c['account_sid']}/Balance.json",
                 auth=(c['api_key'], c['api_token']))
    balance = _first_balance(data, ('balance',))
    if balance is None:
        raise ProviderError('Could not find the balance in the Exotel response')
    currency = next((v for _, v in _find_keys(data, ('currency',)) if isinstance(v, str)), 'INR')
    plan = next((v for _, v in _find_keys(data, ('pricingplan',)) if isinstance(v, str)), '')
    out = {'balance': balance, 'balance_unit': currency, 'raw': data}
    if plan:
        out['plan'] = plan
    return out


def _twilio(c):
    data = _http('GET', f"https://api.twilio.com/2010-04-01/Accounts/{c['account_sid']}/Balance.json",
                 auth=(c['account_sid'], c['auth_token']))
    balance = _to_decimal(data.get('balance'))
    if balance is None:
        raise ProviderError('Twilio returned no balance (sub-accounts do not expose one - use the main account)')
    return {'balance': balance, 'balance_unit': data.get('currency') or 'USD', 'raw': data}


def _plivo(c):
    data = _http('GET', f"https://api.plivo.com/v1/Account/{c['auth_id']}/", auth=(c['auth_id'], c['auth_token']))
    balance = _to_decimal(data.get('cash_credits'))
    if balance is None:
        raise ProviderError('Plivo returned no cash_credits')
    out = {'balance': balance, 'balance_unit': 'USD', 'raw': data}
    if data.get('billing_mode'):
        out['plan'] = str(data['billing_mode'])
    return out


def _vonage(c):
    data = _http('GET', 'https://rest.nexmo.com/account/get-balance', auth=(c['api_key'], c['api_secret']))
    balance = _to_decimal(data.get('value'))
    if balance is None:
        raise ProviderError('Vonage returned no balance value')
    return {'balance': balance, 'balance_unit': 'EUR', 'raw': data}


def _fast2sms(c):
    data = _http('POST', 'https://www.fast2sms.com/dev/wallet', headers={'authorization': c['api_key']})
    balance = _to_decimal(data.get('wallet'))
    if balance is None:
        raise ProviderError(f"Fast2SMS returned no wallet balance: {str(data.get('message', ''))[:120]}")
    return {'balance': balance, 'balance_unit': 'INR', 'raw': data}


def _infobip(c):
    base = c['base_url'].strip()
    if not base.startswith('http'):
        base = 'https://' + base
    host = urlparse(base).hostname or ''
    if not host.endswith('.infobip.com') or urlparse(base).scheme != 'https':
        raise ProviderError('Base URL must be your Infobip https URL, e.g. https://xxxxx.api.infobip.com')
    data = _http('GET', f"https://{host}/account/1/balance", headers={'Authorization': f"App {c['api_key']}"})
    balance = _to_decimal(data.get('balance'))
    if balance is None:
        raise ProviderError('Infobip returned no balance')
    return {'balance': balance, 'balance_unit': data.get('currency') or 'EUR', 'raw': data}


def _sendgrid(c):
    data = _http('GET', 'https://api.sendgrid.com/v3/user/credits', headers={'Authorization': f"Bearer {c['api_key']}"})
    remain = _to_decimal(data.get('remain'))
    if remain is None:
        raise ProviderError('SendGrid returned no credit balance (some plans have unlimited credits)')
    return {'balance': remain, 'balance_unit': 'emails', 'raw': data}


def _brevo(c):
    data = _http('GET', 'https://api.brevo.com/v3/account', headers={'api-key': c['api_key']})
    plans = data.get('plan') or []
    credits = [_to_decimal(p.get('credits')) for p in plans if isinstance(p, dict)]
    credits = [x for x in credits if x is not None]
    out: Dict[str, Any] = {'raw': {'plan': plans}}
    if credits:
        out['balance'], out['balance_unit'] = sum(credits), 'credits'
    ends = [d for d in (_parse_datetime(v) for _, v in _find_keys(plans, ('enddate', 'end_date', 'expir'))) if d]
    if ends:
        out['expires_at'] = max(ends)
    types = [str(p.get('type')) for p in plans if isinstance(p, dict) and p.get('type')]
    if types:
        out['plan'] = ', '.join(sorted(set(types)))
    if len(out) == 1:
        raise ProviderError('Brevo returned no credits or plan end date')
    return out


def _zoho_mail(c):
    dc = c['dc']
    token = _http('POST', f'https://accounts.zoho.{dc}/oauth/v2/token', params={
        'refresh_token': c['refresh_token'], 'client_id': c['client_id'],
        'client_secret': c['client_secret'], 'grant_type': 'refresh_token'}).get('access_token')
    if not token:
        raise ProviderError('Zoho did not return an access token - check client id/secret and refresh token')
    data = _http('GET', f"https://mail.zoho.{dc}/api/organization/{c['zoid']}/subscriptionInfo",
                 headers={'Authorization': f'Zoho-oauthtoken {token}', 'Accept': 'application/json'})
    payload = data.get('data', data)
    out: Dict[str, Any] = {'raw': data}
    for _, value in _find_keys(payload, ['expiry', 'expire', 'renewal', 'nextbilling']):
        expires_at = _parse_datetime(value)
        if expires_at:
            out['expires_at'] = expires_at
            break
    plan = payload.get('basePlan') or payload.get('planName') or payload.get('PLANNAME') or payload.get('plan')
    if isinstance(plan, str) and plan:
        out['plan'] = plan
    for key, value in _find_keys(payload, ['licen', 'users', 'alloted']):
        if isinstance(value, int) or (isinstance(value, str) and value.isdigit()):
            if 'used' in key.lower() or 'active' in key.lower():
                out.setdefault('seats_used', int(value))
            else:
                out.setdefault('seats_total', int(value))
    if 'expires_at' not in out:
        raise ProviderError('Zoho returned no recognisable expiry field - check the scope ZohoMail.organization.subscriptions.READ')
    return out


def _microsoft_365(c):
    token = _http('POST', f"https://login.microsoftonline.com/{c['tenant_id']}/oauth2/v2.0/token", data={
        'client_id': c['client_id'], 'client_secret': c['client_secret'],
        'scope': 'https://graph.microsoft.com/.default', 'grant_type': 'client_credentials'}).get('access_token')
    if not token:
        raise ProviderError('Microsoft did not return an access token')
    headers = {'Authorization': f'Bearer {token}'}
    graph = 'https://graph.microsoft.com'
    filters = [f.strip().upper() for f in (c.get('sku_filter') or '').split(',') if f.strip()]

    def matches(sku):
        return any(f in (sku or '').upper() for f in filters)

    subs = _http('GET', f'{graph}/v1.0/directory/subscriptions', headers=headers).get('value', [])
    if subs and not any(s.get('nextLifecycleDateTime') for s in subs):  # beta-only on some tenants
        try:
            subs = _http('GET', f'{graph}/beta/directory/subscriptions', headers=headers).get('value', subs)
        except ProviderError as exc:
            logger.warning('Graph beta subscriptions fallback failed: %s', exc)
    matching = [s for s in subs if matches(s.get('skuPartNumber', ''))]
    tracked = [s for s in matching if str(s.get('status', '')).lower() != 'expired'] or matching
    if not tracked:
        raise ProviderError('No Microsoft subscription matched the SKU filter. Available: '
                            + ', '.join(sorted({str(s.get('skuPartNumber')) for s in subs})))
    out: Dict[str, Any] = {
        'plan': ', '.join(sorted({s.get('skuPartNumber', '') for s in tracked})),
        'seats_total': sum(int(s.get('totalLicenses') or 0) for s in tracked),
        'raw': {'subscriptions': tracked},
    }
    dates = [d for d in (_parse_datetime(s.get('nextLifecycleDateTime')) for s in tracked) if d]
    if dates:
        out['expires_at'] = min(dates)
    try:
        sku_ids = {s.get('skuId') for s in tracked}
        skus = _http('GET', f'{graph}/v1.0/subscribedSkus', headers=headers).get('value', [])
        out['seats_used'] = sum(int(s.get('consumedUnits') or 0) for s in skus if s.get('skuId') in sku_ids)
    except ProviderError as exc:
        logger.warning('Graph subscribedSkus failed: %s', exc)
    return out


def _ssl_cert(c):
    import ssl
    from cryptography import x509

    host, port = c['host'].strip(), int(c.get('port') or 443)
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE  # we want to read an EXPIRED certificate, not fail on it
    try:
        with socket.create_connection((host, port), timeout=HTTP_TIMEOUT) as sock:
            with context.wrap_socket(sock, server_hostname=host) as tls:
                der = tls.getpeercert(binary_form=True)
    except OSError as exc:
        raise ProviderError(f'Could not connect to {host}:{port}: {type(exc).__name__}') from exc
    cert = x509.load_der_x509_certificate(der)
    issuer = next((a.value for a in cert.issuer if a.oid == x509.NameOID.ORGANIZATION_NAME), '')
    return {'expires_at': cert.not_valid_after_utc, 'plan': f'TLS certificate{f" ({issuer})" if issuer else ""}',
            'raw': {'subject': cert.subject.rfc4514_string(), 'issuer': cert.issuer.rfc4514_string()}}


def _domain_expiry(c):
    domain = c['domain'].strip().lower().rstrip('.')
    tld = domain.rsplit('.', 1)[-1]
    bootstrap = _http('GET', 'https://data.iana.org/rdap/dns.json')
    base = next((urls[0] for tlds, urls in bootstrap.get('services', []) if tld in tlds), None)
    if not base:
        raise ProviderError(f'No public RDAP server is known for .{tld} - enter the expiry date manually')
    data = _http('GET', f"{base.rstrip('/')}/domain/{domain}", headers={'Accept': 'application/rdap+json'})
    expiry = next((e.get('eventDate') for e in data.get('events', []) if e.get('eventAction') == 'expiration'), None)
    parsed = _parse_datetime(expiry)
    if not parsed:
        raise ProviderError('The registry returned no expiry date for this domain')
    return {'expires_at': parsed, 'plan': f'Domain {domain}', 'raw': {'events': data.get('events', [])}}


# --------------------------------------------------------------------------
# catalog
# --------------------------------------------------------------------------
def _manual(key, label, categories, note='', doc_url=''):
    return Provider(key=key, label=label, categories=tuple(categories), note=note or 'No balance API - enter values manually.',
                    doc_url=doc_url)


_ZOHO_DC = (('in', 'India (.in)'), ('com', 'US (.com)'), ('eu', 'Europe (.eu)'), ('com.au', 'Australia (.com.au)'),
            ('jp', 'Japan (.jp)'))

_CATALOG: List[Provider] = [
    # ---- SMS / WhatsApp / voice -------------------------------------------------------------------------
    Provider('gupshup', 'Gupshup (SMS / WhatsApp wallet)', ('sms', 'whatsapp'), (
        Field('app_id', 'App ID', secret=False, env='GUPSHUP_APP_ID'),
        Field('app_token', 'App access token', env='GUPSHUP_APP_TOKEN')), fetch=_gupshup,
        note='Reads the gupshup.io partner wallet. Enterprise SMS accounts have no balance API - use "Gupshup Enterprise SMS".',
        doc_url='https://docs.gupshup.io/reference/get_partner-app-appid-wallet-balance'),
    _manual('gupshup_enterprise', 'Gupshup Enterprise SMS', ['sms'], 'enterprise.smsgupshup.com has no documented balance API.'),
    Provider('exotel', 'Exotel', ('sms', 'voice'), (
        Field('account_sid', 'Account SID', secret=False),
        Field('api_key', 'API key'), Field('api_token', 'API token'),
        Field('region', 'Region', secret=False, default='api.exotel.com',
              options=(('api.exotel.com', 'Singapore (api.exotel.com)'), ('api.in.exotel.com', 'Mumbai (api.in.exotel.com)')))),
        fetch=_exotel, doc_url='https://developer.exotel.com/docs/voice-v1/api-reference/balance'),
    Provider('twilio', 'Twilio', ('sms', 'whatsapp', 'voice'), (
        Field('account_sid', 'Account SID', secret=False), Field('auth_token', 'Auth token')), fetch=_twilio,
        doc_url='https://www.twilio.com/docs/usage/api/account'),
    Provider('plivo', 'Plivo', ('sms', 'voice'), (
        Field('auth_id', 'Auth ID', secret=False), Field('auth_token', 'Auth token')), fetch=_plivo,
        doc_url='https://www.plivo.com/docs/account/api/account/retrieve-account-details/'),
    Provider('vonage', 'Vonage (Nexmo)', ('sms', 'voice'), (
        Field('api_key', 'API key', secret=False), Field('api_secret', 'API secret')), fetch=_vonage,
        doc_url='https://developer.vonage.com/en/api/account'),
    Provider('fast2sms', 'Fast2SMS', ('sms',), (Field('api_key', 'API key'),), fetch=_fast2sms,
             doc_url='https://docs.fast2sms.com/reference/wallet-balance.md'),
    Provider('infobip', 'Infobip', ('sms', 'whatsapp', 'voice'), (
        Field('base_url', 'Base URL', secret=False, placeholder='xxxxx.api.infobip.com'),
        Field('api_key', 'API key')), fetch=_infobip,
        doc_url='https://www.infobip.com/docs/api/platform/account-management/balance/get-account-balance.md'),
    _manual('kaleyra', 'Kaleyra', ['sms', 'whatsapp', 'voice'], 'No documented balance endpoint found.'),
    _manual('telesign', 'Telesign', ['sms', 'voice'], 'The Telesign API exposes no balance.'),
    _manual('msg91', 'MSG91', ['sms', 'whatsapp'], 'Balance endpoint only confirmed by community sources.'),
    _manual('textlocal', 'Textlocal', ['sms']),
    _manual('twofactor', '2Factor.in', ['sms', 'voice']),
    _manual('routemobile', 'Route Mobile', ['sms']),
    _manual('sinch', 'Sinch', ['sms', 'voice']),
    _manual('meta_whatsapp', 'Meta WhatsApp Cloud API', ['whatsapp'], 'Meta offers no balance API - see Billing Hub.'),
    _manual('interakt', 'Interakt', ['whatsapp']),
    _manual('aisensy', 'AiSensy', ['whatsapp']),
    _manual('wati', 'Wati', ['whatsapp']),
    _manual('knowlarity', 'Knowlarity', ['voice']),
    _manual('ozonetel', 'Ozonetel', ['voice']),
    # ---- email -------------------------------------------------------------------------------------------
    Provider('zoho_mail', 'Zoho Mail', ('email_business',), (
        Field('dc', 'Data centre', secret=False, default='in', options=_ZOHO_DC),
        Field('zoid', 'Organization ID (zoid)', secret=False, env='ZOHO_ZOID'),
        Field('client_id', 'Client ID', env='ZOHO_CLIENT_ID'),
        Field('client_secret', 'Client secret', env='ZOHO_CLIENT_SECRET'),
        Field('refresh_token', 'Refresh token', env='ZOHO_REFRESH_TOKEN')), fetch=_zoho_mail,
        note='Self-client OAuth with scope ZohoMail.organization.subscriptions.READ.',
        doc_url='https://www.zoho.com/mail/help/api/get-org-subscription-info.html'),
    Provider('microsoft_365', 'Microsoft 365 / Teams', ('email_business', 'collaboration'), (
        Field('tenant_id', 'Tenant ID', secret=False, env='MS_TENANT_ID'),
        Field('client_id', 'Client (application) ID', secret=False, env='MS_CLIENT_ID'),
        Field('client_secret', 'Client secret', env='MS_CLIENT_SECRET'),
        Field('sku_filter', 'SKU filter', secret=False, required=False, default='TEAMS,O365,SPB,SPE,M365',
              placeholder='TEAMS,O365,SPB,SPE,M365', env='MS_SKU_FILTER')), fetch=_microsoft_365,
        note='Entra app with application permission Organization.Read.All and admin consent.',
        doc_url='https://learn.microsoft.com/en-us/graph/api/directory-list-subscriptions'),
    _manual('google_workspace', 'Google Workspace', ['email_business', 'collaboration'],
            'Only per-user licences are readable via API (no renewal date) - enter values manually.'),
    _manual('rediffmail', 'Rediffmail Pro', ['email_business']),
    _manual('godaddy_email', 'GoDaddy email', ['email_business']),
    Provider('sendgrid', 'SendGrid', ('email_transactional',), (Field('api_key', 'API key'),), fetch=_sendgrid,
             doc_url='https://www.twilio.com/docs/sendgrid/api-reference/users-api/retrieve-your-credit-balance'),
    Provider('brevo', 'Brevo (Sendinblue)', ('email_transactional',), (Field('api_key', 'API key'),), fetch=_brevo,
             verified=False, note='Plan end-date field name not confirmed - verify with "Test connection".',
             doc_url='https://developers.brevo.com/reference/get-account'),
    _manual('amazon_ses', 'Amazon SES', ['email_transactional']),
    _manual('mailgun', 'Mailgun', ['email_transactional']),
    _manual('mandrill', 'Mailchimp Transactional (Mandrill)', ['email_transactional']),
    _manual('zeptomail', 'Zoho ZeptoMail', ['email_transactional'], 'Credits show only in the dashboard and expire 6 months after purchase.'),
    _manual('postmark', 'Postmark', ['email_transactional']),
    # ---- meetings / collaboration / AI tools --------------------------------------------------------------
    _manual('zoom', 'Zoom', ['collaboration']),
    _manual('webex', 'Webex', ['collaboration']),
    _manual('slack', 'Slack', ['collaboration']),
    _manual('read_ai', 'Read.ai', ['ai_tools'], 'Read.ai has no billing API - enter the renewal date manually.'),
    _manual('otter', 'Otter.ai', ['ai_tools']),
    _manual('fireflies', 'Fireflies.ai', ['ai_tools']),
    _manual('tldv', 'tl;dv', ['ai_tools']),
    _manual('fathom', 'Fathom', ['ai_tools']),
    # ---- domains & SSL ------------------------------------------------------------------------------------
    Provider('ssl_cert', 'SSL / TLS certificate', ('domains_ssl',), (
        Field('host', 'Host name', secret=False, placeholder='www.example.com'),
        Field('port', 'Port', secret=False, required=False, default='443')), fetch=_ssl_cert,
        note='No credentials needed - reads the certificate expiry directly from the server.'),
    Provider('domain_expiry', 'Domain name expiry (RDAP)', ('domains_ssl',), (
        Field('domain', 'Domain', secret=False, placeholder='example.com'),), fetch=_domain_expiry,
        note='No credentials needed - uses the public RDAP registry lookup.', verified=False),
    # ---- cloud / developer --------------------------------------------------------------------------------
    _manual('aws', 'AWS', ['cloud'], 'AWS spend is tracked on the AWS Costs page.'),
    _manual('azure', 'Microsoft Azure', ['cloud']),
    _manual('gcp', 'Google Cloud', ['cloud']),
    _manual('github', 'GitHub', ['cloud']),
    _manual('openai', 'OpenAI', ['cloud', 'ai_tools'], 'Prepaid balance has no API - enter it manually.'),
    _manual('anthropic', 'Anthropic', ['cloud', 'ai_tools'], 'Prepaid balance has no API - enter it manually.'),
    # ---- anything else ------------------------------------------------------------------------------------
    _manual('manual_other', 'Other service (manual)', [c for c, _ in CATEGORIES],
            'Any service you want to track by hand: you enter the balance and expiry date.'),
]

PROVIDERS: Dict[str, Provider] = {p.key: p for p in _CATALOG}


def get_provider(key: str) -> Optional[Provider]:
    return PROVIDERS.get(key)


def resolve_credentials(spec: Provider, stored: Dict[str, str]) -> Dict[str, str]:
    """Stored value, else the legacy backend/.env variable, else the field default."""
    out: Dict[str, str] = {}
    for f in spec.fields:
        value = str(stored.get(f.name) or '').strip()
        if not value and f.env:
            value = _env(f.env)
        out[f.name] = value or f.default
    return out


def missing_fields(spec: Provider, creds: Dict[str, str]) -> List[str]:
    return [f.label for f in spec.fields if f.required and not creds.get(f.name)]


def catalog_payload() -> Dict[str, Any]:
    return {
        'categories': [{'key': k, 'label': v} for k, v in CATEGORIES],
        'providers': [{
            'key': p.key, 'label': p.label, 'categories': list(p.categories), 'manual': p.manual,
            'note': p.note, 'doc_url': p.doc_url, 'verified': p.verified,
            'fields': [{'name': f.name, 'label': f.label, 'secret': f.secret, 'required': f.required,
                        'placeholder': f.placeholder, 'default': f.default,
                        'options': [{'value': v, 'label': l} for v, l in f.options]} for f in p.fields],
        } for p in _CATALOG],
    }
