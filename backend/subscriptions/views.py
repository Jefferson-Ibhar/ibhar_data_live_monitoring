import hmac
import logging
import os
import re
import time
from datetime import datetime, time as dt_time, timedelta, timezone as dt_timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import urlparse

from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .crypto import CredentialsUnreadable
from .models import ServiceSubscription, SubscriptionAlert
from .providers import (
    CATEGORY_LABELS, ProviderError, catalog_payload, get_provider, missing_fields, resolve_credentials,
)
from .services import (
    SEVERITY_RANK, record_manual_reading, refresh_all, refresh_subscription, run_fetch, serialize, sync_alerts,
    with_readings,
)

logger = logging.getLogger(__name__)

EDITABLE_TEXT = ('plan', 'balance_unit', 'notes')
EDITABLE_INT = ('seats_total', 'seats_used')
REQUIRED_INT = ('expiry_warning_days', 'expiry_critical_days', 'runway_warning_days', 'runway_critical_days',
                'alert_repeat_hours')
EDITABLE_DECIMAL = ('balance', 'balance_warning', 'balance_critical')

FORCED_REFRESH_COOLDOWN_SECONDS = 30
_last_forced_refresh = 0.0


# --------------------------------------------------------------------------
# admin gate
# --------------------------------------------------------------------------
def admin_error(request):
    """
    Optional gate for everything that changes services or touches credentials.

    Open by default: the app is only reachable inside the firm. If SUBSCRIPTIONS_ADMIN_KEY is set in
    backend/.env the gate switches on and requests must send the same value in the X-Admin-Key header
    (the Settings page then asks for it once). Use it if the app is ever exposed beyond the firm.
    """
    expected = os.getenv('SUBSCRIPTIONS_ADMIN_KEY', '').strip()
    if not expected:
        return None
    supplied = request.headers.get('X-Admin-Key', '')
    if not hmac.compare_digest(supplied.encode(), expected.encode()):
        return Response({'success': False, 'code': 'admin_key_invalid', 'error': 'The admin key is missing or wrong.'},
                        status=status.HTTP_401_UNAUTHORIZED)
    return None


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def _summary(items):
    counts = {k: 0 for k in SEVERITY_RANK}
    for item in items:
        counts[item['severity']] += 1
    return {'counts': counts, 'needs_attention': counts['warning'] + counts['critical'] + counts['expired']}


def _list_payload(include_all=False):
    qs = with_readings(ServiceSubscription.objects.all() if include_all else ServiceSubscription.objects.filter(is_monitored=True))
    items = [serialize(s) for s in qs]
    items.sort(key=lambda i: (-SEVERITY_RANK[i['severity']], i['category_label'], i['display_name']))
    return {'success': True, 'data': items, 'summary': _summary([i for i in items if i['is_monitored']])}


DATE_ONLY = re.compile(r'^\d{4}-\d{2}-\d{2}$')


def _end_of_day_zone():
    """Date-only expiries mean "valid through the end of that day" in the business timezone (default IST, UTC+5:30)."""
    try:
        minutes = int(os.getenv('SUBSCRIPTIONS_UTC_OFFSET_MINUTES', '330'))
    except ValueError:
        minutes = 330
    return dt_timezone(timedelta(minutes=minutes))


def _parse_expiry(value):
    if value in (None, ''):
        return None
    text = str(value).strip()
    if DATE_ONLY.match(text):
        # NB: django's parse_datetime() also accepts "2026-11-18" and returns MIDNIGHT, which would make a plan
        # "expiring on the 18th" count as expired from the start of that day - so handle date-only first.
        day = parse_date(text)  # raises ValueError for impossible dates such as 2026-02-31
        return datetime.combine(day, dt_time(23, 59, 59), tzinfo=_end_of_day_zone())
    dt = parse_datetime(text)
    if dt:
        return dt if dt.tzinfo else dt.replace(tzinfo=dt_timezone.utc)
    raise ValueError('expires_at must be YYYY-MM-DD or ISO-8601')


def _new_slug(provider_key):
    base = re.sub(r'[^a-z0-9]+', '-', provider_key.lower()).strip('-') or 'service'
    slug, n = base, 1
    while ServiceSubscription.objects.filter(service=slug).exists():
        n += 1
        slug = f'{base}-{n}'
    return slug[:50]


def _bool(value):
    return value if isinstance(value, bool) else str(value).strip().lower() in ('1', 'true', 'yes', 'on')


def apply_updates(sub, data, spec):
    """Apply editable fields from a request body onto `sub`. Returns (error message | None, credentials_changed)."""
    credentials_changed = False
    try:
        for field in EDITABLE_TEXT:
            if field in data:
                setattr(sub, field, str(data[field] or '').strip())
        if 'display_name' in data:
            name = str(data['display_name'] or '').strip()
            if not name:
                return 'Name cannot be empty', False
            sub.display_name = name[:100]
        if 'vendor_url' in data:
            url = str(data['vendor_url'] or '').strip()
            if url and urlparse(url).scheme not in ('http', 'https'):
                return 'Console link must start with http:// or https://', False
            sub.vendor_url = url
        if 'category' in data:
            if data['category'] not in CATEGORY_LABELS or (spec and data['category'] not in spec.categories):
                return 'This provider is not available in that category', False
            sub.category = data['category']
        for field in EDITABLE_INT:
            if field in data:
                setattr(sub, field, None if data[field] in (None, '') else int(data[field]))
        for field in REQUIRED_INT:
            if field in data:
                if data[field] in (None, ''):
                    return f'{field} cannot be empty', False
                value = int(data[field])
                if value < 0:
                    return f'{field} cannot be negative', False
                setattr(sub, field, value)
        for field in EDITABLE_DECIMAL:
            if field in data:
                setattr(sub, field, None if data[field] in (None, '') else Decimal(str(data[field])))
        if 'expires_at' in data:
            sub.expires_at = _parse_expiry(data['expires_at'])
        if 'is_monitored' in data:
            sub.is_monitored = _bool(data['is_monitored'])
    except (ValueError, InvalidOperation, TypeError) as exc:
        return str(exc), False

    if _bool(data.get('clear_credentials', False)):
        sub.credentials_encrypted = ''
        credentials_changed = True
    provided = data.get('credentials')
    if provided:
        if not isinstance(provided, dict) or spec is None:
            return 'credentials must be an object', False
        allowed = {f.name for f in spec.fields}
        unknown = sorted(set(provided) - allowed)
        if unknown:
            return f"Unknown credential field(s) for {spec.label}: {', '.join(unknown)}", False
        try:
            merged = sub.get_credentials()
        except CredentialsUnreadable:
            merged = {}
        for name, value in provided.items():
            if isinstance(value, str) and value.strip():  # blank = keep what is stored
                merged[name] = value.strip()
                credentials_changed = True
        sub.set_credentials(merged)
    return None, credentials_changed


# --------------------------------------------------------------------------
# endpoints
# --------------------------------------------------------------------------
@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def subscription_collection_view(request):
    """
    GET  /api/subscriptions/        monitored services (?all=1 includes the ones hidden from the page).
                                    Refreshes stale API-backed services first.
    POST /api/subscriptions/        add a service (admin key).
    """
    if request.method == 'GET':
        try:
            refresh_all(force=False)
        except Exception as exc:
            logger.error('Subscription auto-refresh failed: %s', exc, exc_info=True)
        return Response(_list_payload(include_all=request.query_params.get('all') == '1'))

    denied = admin_error(request)
    if denied:
        return denied
    data = request.data
    spec = get_provider(data.get('provider', ''))
    if spec is None:
        return Response({'success': False, 'error': 'Unknown provider'}, status=status.HTTP_400_BAD_REQUEST)
    category = data.get('category') or spec.categories[0]
    sub = ServiceSubscription(service=_new_slug(spec.key), display_name=spec.label, provider=spec.key,
                              category=category if category in spec.categories else spec.categories[0])
    body = dict(data)
    body.setdefault('display_name', spec.label)
    body.setdefault('category', sub.category)
    error, _ = apply_updates(sub, body, spec)
    if error:
        return Response({'success': False, 'error': error}, status=status.HTTP_400_BAD_REQUEST)
    sub.save()
    record_manual_reading(sub)
    if not spec.manual:
        refresh_subscription(sub)  # fetch right away so the card is populated (errors are recorded on the card)
    sync_alerts()
    return Response({'success': True, 'data': serialize(sub)}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([AllowAny])
def catalog_view(request):
    """GET /api/subscriptions/catalog/ - categories and providers with the credential fields each needs."""
    return Response({'success': True, **catalog_payload()})


@api_view(['GET'])
@permission_classes([AllowAny])
def subscription_alerts_view(request):
    """
    GET /api/subscriptions/alerts/ - active alerts for the Alerts page / sidebar badge.
    Database only (no vendor API calls), so it is cheap enough for the dashboard's polling loop;
    refreshing the data itself is done by the background worker and the Subscriptions page.
    """
    try:
        return Response({'success': True, 'alerts': sync_alerts(use_cache=True)})
    except Exception as exc:
        logger.error('Subscription alerts failed: %s', exc, exc_info=True)
        return Response({'success': False, 'alerts': [], 'error': 'Subscription alerts unavailable'},
                        status=status.HTTP_503_SERVICE_UNAVAILABLE)


@api_view(['POST'])
@permission_classes([AllowAny])
def subscription_refresh_view(request):
    """POST /api/subscriptions/refresh/ - re-fetch every monitored service (at most once per 30 s)."""
    global _last_forced_refresh
    now = time.monotonic()
    if now - _last_forced_refresh >= FORCED_REFRESH_COOLDOWN_SECONDS:
        _last_forced_refresh = now
        refresh_all(force=True)
    return Response(_list_payload())


@api_view(['GET'])
@permission_classes([AllowAny])
def admin_check_view(request):
    """GET /api/subscriptions/admin-check/ - 200 when editing is allowed; `gated` says whether a key is required."""
    denied = admin_error(request)
    return denied or Response({'success': True, 'gated': bool(os.getenv('SUBSCRIPTIONS_ADMIN_KEY', '').strip())})


@api_view(['POST'])
@permission_classes([AllowAny])
def test_connection_view(request):
    """
    POST /api/subscriptions/test/ - try credentials WITHOUT saving anything.
    Body: {provider, credentials}            for a service being added, or
          {service, credentials?}            to test a saved service (credentials entered now override stored ones).
    """
    denied = admin_error(request)
    if denied:
        return denied
    data = request.data
    stored = {}
    if data.get('service'):
        try:
            sub = ServiceSubscription.objects.get(service=data['service'])
        except ServiceSubscription.DoesNotExist:
            return Response({'success': False, 'error': 'Unknown service'}, status=status.HTTP_404_NOT_FOUND)
        spec = get_provider(sub.provider)
        try:
            stored = sub.get_credentials()
        except CredentialsUnreadable:
            stored = {}
    else:
        spec = get_provider(data.get('provider', ''))
    if spec is None:
        return Response({'success': False, 'error': 'Unknown provider'}, status=status.HTTP_400_BAD_REQUEST)
    if spec.manual:
        return Response({'success': False, 'error': f'{spec.label} has no API - its values are entered manually.'})

    allowed = {f.name for f in spec.fields}
    entered = {k: v.strip() for k, v in (data.get('credentials') or {}).items()
               if k in allowed and isinstance(v, str) and v.strip()}
    creds = resolve_credentials(spec, {**stored, **entered})
    missing = missing_fields(spec, creds)
    if missing:
        return Response({'success': False, 'error': 'Missing: ' + ', '.join(missing)})
    try:
        result = run_fetch(spec, creds)
    except ProviderError as exc:
        return Response({'success': False, 'error': str(exc)})

    def clean(value):
        if isinstance(value, datetime):
            return value.isoformat()
        if isinstance(value, Decimal):
            return float(value)
        return value

    return Response({'success': True, 'result': {
        k: clean(result[k]) for k in ('plan', 'expires_at', 'balance', 'balance_unit', 'seats_total', 'seats_used')
        if result.get(k) is not None}})


@api_view(['PATCH', 'DELETE'])
@permission_classes([AllowAny])
def subscription_detail_view(request, service):
    """PATCH /api/subscriptions/<service>/ edit values, thresholds, visibility, credentials; DELETE removes it."""
    denied = admin_error(request)
    if denied:
        return denied
    try:
        sub = ServiceSubscription.objects.get(service=service)
    except ServiceSubscription.DoesNotExist:
        return Response({'success': False, 'error': 'Unknown service'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        SubscriptionAlert.objects.filter(service=service).delete()
        sub.delete()  # readings cascade
        sync_alerts()  # drop its alerts from the cached result immediately
        return Response({'success': True})

    was_monitored = sub.is_monitored
    error, credentials_changed = apply_updates(sub, request.data, get_provider(sub.provider))
    if error:
        return Response({'success': False, 'error': error}, status=status.HTTP_400_BAD_REQUEST)
    sub.save()
    if 'balance' in request.data or 'seats_used' in request.data:
        record_manual_reading(sub)
    spec = get_provider(sub.provider)
    if spec and not spec.manual and sub.is_monitored and (
            credentials_changed or (not was_monitored and sub.last_checked_at is None)):
        refresh_subscription(sub)  # show the new values right away
    sync_alerts()
    return Response({'success': True, 'data': serialize(sub)})
