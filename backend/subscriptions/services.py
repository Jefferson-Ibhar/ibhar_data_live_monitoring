import logging
import os
import threading
import time
from datetime import timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional

from django.db.models import Prefetch
from django.utils import timezone

from .crypto import CredentialsUnreadable
from .models import ServiceSubscription, SubscriptionAlert, SubscriptionReading
from .providers import (
    CATEGORY_LABELS, ProviderError, get_provider, missing_fields, resolve_credentials,
)

logger = logging.getLogger(__name__)

_refresh_lock = threading.Lock()

DEFAULT_SERVICES = [
    {
        'service': ServiceSubscription.SERVICE_GUPSHUP,
        'display_name': 'Gupshup SMS',
        'vendor_url': 'https://enterprise.smsgupshup.com',
        'balance_unit': 'INR',
    },
    {
        'service': ServiceSubscription.SERVICE_ZOHO_MAIL,
        'display_name': 'Zoho Mail',
        'vendor_url': 'https://mailadmin.zoho.in',
    },
    {
        'service': ServiceSubscription.SERVICE_MS_TEAMS,
        'display_name': 'Microsoft Teams',
        'vendor_url': 'https://admin.microsoft.com/#/subscriptions',
    },
    {
        'service': ServiceSubscription.SERVICE_READ_AI,
        'display_name': 'Read.ai',
        'vendor_url': 'https://app.read.ai',
    },
]

SEVERITY_RANK = {'ok': 0, 'unknown': 1, 'warning': 2, 'critical': 3, 'expired': 4}


def refresh_interval() -> timedelta:
    try:
        minutes = int(os.getenv('SUBSCRIPTIONS_REFRESH_MINUTES', '360'))
    except ValueError:
        minutes = 360
    return timedelta(minutes=max(15, minutes))


LEGACY_PROVIDERS = {
    'gupshup': ('gupshup', 'sms'),
    'zoho_mail': ('zoho_mail', 'email_business'),
    'ms_teams': ('microsoft_365', 'collaboration'),
    'read_ai': ('read_ai', 'ai_tools'),
}


def ensure_default_services() -> None:
    """
    Create the four services this deployment started with. NOT called at runtime any more: services are
    managed from Settings (the first-run data migration seeds these once). Kept for tests and manual repair.
    """
    for spec in DEFAULT_SERVICES:
        provider, category = LEGACY_PROVIDERS[spec['service']]
        defaults = {k: v for k, v in spec.items() if k != 'service'}
        defaults.update(provider=provider, category=category)
        ServiceSubscription.objects.get_or_create(service=spec['service'], defaults=defaults)


# --------------------------------------------------------------------------
# Refresh
# --------------------------------------------------------------------------
def scrub(message: str, creds: Optional[Dict[str, str]]) -> str:
    """Never let a credential value reach the UI or the logs through an error message."""
    out = str(message)
    for value in (creds or {}).values():
        if value and len(value) >= 4:
            out = out.replace(value, '***')
    return out


def resolve(sub: ServiceSubscription):
    """
    -> (provider spec | None, usable credentials | None, problem message | None)
    credentials is None for manual services and for API services whose required fields are not filled in yet.
    """
    spec = get_provider(sub.provider)
    if spec is None or spec.manual:
        return spec, None, None
    try:
        stored = sub.get_credentials()
    except CredentialsUnreadable as exc:
        return spec, None, f'{exc}. Re-enter the credentials in Settings.'
    creds = resolve_credentials(spec, stored)
    if missing_fields(spec, creds):
        return spec, None, None
    return spec, creds, None


def run_fetch(spec, creds: Dict[str, str]) -> Dict[str, Any]:
    """Call a provider adapter, turning any failure into a ProviderError with a safe message."""
    try:
        return spec.fetch(creds)
    except ProviderError as exc:
        raise ProviderError(scrub(exc, creds)) from None
    except Exception as exc:  # unexpected shape of a vendor response, programming error...
        logger.warning('Provider %s failed unexpectedly', spec.key, exc_info=True)
        raise ProviderError(f'Unexpected {type(exc).__name__} while reading {spec.label}') from None


def refresh_subscription(sub: ServiceSubscription) -> ServiceSubscription:
    spec, creds, problem = resolve(sub)
    now = timezone.now()

    if problem:
        sub.last_status = ServiceSubscription.STATUS_ERROR
        sub.last_error = problem
    elif creds is None:
        # Manual service (or credentials not entered yet): nothing to fetch.
        sub.last_status = ServiceSubscription.STATUS_MANUAL
        sub.last_error = ''
    else:
        try:
            data = run_fetch(spec, creds)
        except ProviderError as exc:
            logger.warning('Subscription refresh failed for %s: %s', sub.service, exc)
            sub.last_status = ServiceSubscription.STATUS_ERROR
            sub.last_error = str(exc)[:2000]
        else:
            for field in ('plan', 'expires_at', 'balance', 'balance_unit', 'seats_total', 'seats_used'):
                if data.get(field) is not None:
                    setattr(sub, field, data[field])
            sub.raw = _json_safe(data.get('raw', {}))
            sub.last_status = ServiceSubscription.STATUS_OK
            sub.last_error = ''
            if sub.balance is not None or sub.seats_used is not None:
                SubscriptionReading.objects.create(
                    subscription=sub, recorded_at=now, balance=sub.balance, seats_used=sub.seats_used, source='api'
                )

    sub.last_checked_at = now
    sub.save()
    return sub


def refresh_all(force: bool = False) -> List[ServiceSubscription]:
    """Refresh every MONITORED service whose last check is older than the refresh interval (or all if force)."""
    refreshed = False
    with _refresh_lock:
        cutoff = timezone.now() - refresh_interval()
        subs = list(ServiceSubscription.objects.filter(is_monitored=True))
        for sub in subs:
            if force or sub.last_checked_at is None or sub.last_checked_at < cutoff:
                refresh_subscription(sub)
                refreshed = True
        _purge_old_readings()
    if refreshed:
        # Outside the lock: alert bookkeeping only reads/writes this app's tables.
        try:
            sync_alerts()
        except Exception:
            logger.exception('Could not sync subscription alerts')
    return subs


_last_housekeeping = {'readings': 0.0, 'alerts': 0.0}


def _hourly(key: str) -> bool:
    """True at most once per hour per key (per process)."""
    now = time.monotonic()
    if now - _last_housekeeping[key] < 3600:
        return False
    _last_housekeeping[key] = now
    return True


def _purge_old_readings(days: int = 90) -> None:
    if _hourly('readings'):
        SubscriptionReading.objects.filter(recorded_at__lt=timezone.now() - timedelta(days=days)).delete()


def record_manual_reading(sub: ServiceSubscription) -> None:
    if sub.balance is not None or sub.seats_used is not None:
        SubscriptionReading.objects.create(
            subscription=sub, balance=sub.balance, seats_used=sub.seats_used, source='manual'
        )


def _json_safe(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


# --------------------------------------------------------------------------
# Evaluation
# --------------------------------------------------------------------------
READINGS_KEPT_DAYS = 90


def with_readings(queryset):
    """Load balance history for many services in ONE extra query (each query is a network round trip to Supabase)."""
    since = timezone.now() - timedelta(days=READINGS_KEPT_DAYS)
    return queryset.prefetch_related(
        Prefetch('readings', queryset=SubscriptionReading.objects.filter(recorded_at__gte=since).order_by('recorded_at'))
    )


def balance_readings(sub: ServiceSubscription) -> list:
    """Readings that carry a balance, oldest first. Uses prefetched data when available."""
    return sorted((r for r in sub.readings.all() if r.balance is not None), key=lambda r: r.recorded_at)


def burn_rate_per_day(sub: ServiceSubscription, window_days: int = 14, readings: Optional[list] = None) -> Optional[Decimal]:
    """
    Average balance consumed per day over the window. Top-ups (balance increases)
    are ignored so a recharge does not produce a negative burn.
    """
    since = timezone.now() - timedelta(days=window_days)
    readings = [r for r in (balance_readings(sub) if readings is None else readings) if r.recorded_at >= since]
    if len(readings) < 2:
        return None
    span_days = (readings[-1].recorded_at - readings[0].recorded_at).total_seconds() / 86400
    if span_days < 0.25:  # need at least ~6h of data
        return None
    consumed = sum(
        (prev.balance - cur.balance) for prev, cur in zip(readings, readings[1:]) if cur.balance < prev.balance
    )
    return (Decimal(consumed) / Decimal(str(span_days))).quantize(Decimal('0.01'))


def _worst(current: str, candidate: str) -> str:
    return candidate if SEVERITY_RANK[candidate] > SEVERITY_RANK[current] else current


ALERT_TITLES = {
    'expiry': 'Subscription expiring',
    'expired': 'Subscription expired',
    'balance': 'Low balance',
    'runway': 'Balance running out',
    'seats': 'All licences in use',
    'api_error': 'Balance / expiry check failing',
}


def balance_cycle(sub: ServiceSubscription, readings: Optional[list] = None) -> str:
    """
    Marker for the current top-up cycle (date of the latest balance increase, else of the
    first reading). Part of balance alert keys so that, after a top-up, a later low-balance
    situation raises a fresh alert instead of staying silenced by an old acknowledgement.
    """
    readings = balance_readings(sub) if readings is None else readings
    if not readings:
        return 'initial'
    marker = readings[0].recorded_at
    for prev, cur in zip(readings, readings[1:]):
        if cur.balance > prev.balance:
            marker = cur.recorded_at
    return marker.date().isoformat()


def evaluate(sub: ServiceSubscription) -> Dict[str, Any]:
    now = timezone.now()
    severity = 'ok'
    issues: List[Dict[str, str]] = []
    # Critical / expired alerts re-trigger every `alert_repeat_hours`: the time window is part of the alert key,
    # so acknowledging one window's alert does not silence the next one. 0 = raise once and stay acknowledged.
    repeat = sub.alert_repeat_hours or 0
    window = f'w{int(now.timestamp() // (repeat * 3600))}' if repeat > 0 else ''

    def add(kind: str, level: str, message: str, marker: str = '', affects_status: bool = True):
        nonlocal severity
        if window and level in ('critical', 'expired'):
            marker = f'{marker}-{window}' if marker else window
        issues.append({'kind': kind, 'level': level, 'message': message, 'marker': marker})
        if affects_status:
            severity = _worst(severity, level)

    days_left = None
    if sub.expires_at:
        days_left = (sub.expires_at - now).total_seconds() / 86400
        expiry_marker = sub.expires_at.date().isoformat()
        if days_left < 0:
            add('expiry', 'expired', f'Expired {abs(int(days_left))} day(s) ago', expiry_marker)
        elif days_left <= sub.expiry_critical_days:
            add('expiry', 'critical', f'Expires in {int(days_left)} day(s)', expiry_marker)
        elif days_left <= sub.expiry_warning_days:
            add('expiry', 'warning', f'Expires in {int(days_left)} day(s)', expiry_marker)

    readings = balance_readings(sub)
    burn = burn_rate_per_day(sub, readings=readings)
    runway_days = None
    if sub.balance is not None:
        cycle = balance_cycle(sub, readings)
        if burn and burn > 0:
            runway_days = float(sub.balance / burn)
        if sub.balance_critical is not None and sub.balance <= sub.balance_critical:
            add('balance', 'critical', f'Balance {sub.balance} {sub.balance_unit} below critical limit', cycle)
        elif sub.balance_warning is not None and sub.balance <= sub.balance_warning:
            add('balance', 'warning', f'Balance {sub.balance} {sub.balance_unit} below warning limit', cycle)
        if runway_days is not None:
            if runway_days <= sub.runway_critical_days:
                add('runway', 'critical', f'Balance runs out in ~{runway_days:.0f} day(s)', cycle)
            elif runway_days <= sub.runway_warning_days:
                add('runway', 'warning', f'Balance runs out in ~{runway_days:.0f} day(s)', cycle)

    if sub.seats_total and sub.seats_used is not None and sub.seats_used >= sub.seats_total:
        add('seats', 'warning', f'All {sub.seats_total} licences in use', str(sub.seats_total))

    if sub.expires_at is None and sub.balance is None:
        add('unset', 'unknown', 'No expiry date or balance recorded yet')

    if sub.last_status == ServiceSubscription.STATUS_ERROR:
        # Not part of the card status, but alerted: a failing check means we silently stop monitoring.
        add('api_error', 'warning', f'Last API check failed: {sub.last_error[:200]}',
            (sub.last_checked_at or now).date().isoformat(), affects_status=False)

    return {
        'severity': severity,
        'reasons': [i['message'] for i in issues],
        'issues': issues,
        'days_left': None if days_left is None else round(days_left, 1),
        'burn_rate_per_day': None if burn is None else float(burn),
        'runway_days': None if runway_days is None else round(runway_days, 1),
    }


# --------------------------------------------------------------------------
# Alerts
# --------------------------------------------------------------------------
def alert_payloads(sub: ServiceSubscription, evaluation: Dict[str, Any]) -> List[Dict[str, str]]:
    """Alerts for one service: one per warning/critical/expired issue, with a stable key."""
    out = []
    for issue in evaluation['issues']:
        if issue['level'] not in ('warning', 'critical', 'expired'):
            continue
        kind = 'expired' if issue['level'] == 'expired' else issue['kind']
        out.append({
            'key': f"sub-alert-{sub.service}-{issue['kind']}-{issue['level']}-{issue['marker'] or 'x'}",
            'severity': 'WARNING' if issue['level'] == 'warning' else 'CRITICAL',
            'kind': kind,
            'title': f"{sub.display_name}: {ALERT_TITLES[kind]}",
            'message': issue['message'],
        })
    return out


ALERTS_CACHE_SECONDS = 60
_alerts_cache: Dict[str, Any] = {'at': 0.0, 'value': None}


def sync_alerts(use_cache: bool = False) -> List[Dict[str, Any]]:
    """
    Recompute the alerts of every monitored service, record first-seen times, and return the active ones.
    Idempotent. Costs a fixed handful of queries however many services exist (services + their history are
    loaded together, alert rows are fetched in one go and only written when something changed), and the
    result is cached for ALERTS_CACHE_SECONDS when `use_cache` is set - the dashboard polls this often.
    """
    if use_cache and _alerts_cache['value'] is not None and time.monotonic() - _alerts_cache['at'] < ALERTS_CACHE_SECONDS:
        return list(_alerts_cache['value'])

    now = timezone.now()
    wanted = []  # (service, payload)
    for sub in with_readings(ServiceSubscription.objects.filter(is_monitored=True)):
        for a in alert_payloads(sub, evaluate(sub)):
            wanted.append((sub, a))

    existing = {o.alert_key: o for o in SubscriptionAlert.objects.filter(alert_key__in=[a['key'] for _, a in wanted])} if wanted else {}
    to_create, active = [], []
    for sub, a in wanted:
        obj = existing.get(a['key'])
        if obj is None:
            obj = SubscriptionAlert(alert_key=a['key'], service=sub.service, kind=a['kind'], severity=a['severity'],
                                    title=a['title'], message=a['message'], first_seen_at=now)
            to_create.append(obj)
        elif (obj.message, obj.title, obj.severity) != (a['message'], a['title'], a['severity']) or \
                now - obj.last_seen_at > timedelta(hours=1):
            obj.message, obj.title, obj.severity = a['message'], a['title'], a['severity']
            obj.save(update_fields=['message', 'title', 'severity', 'last_seen_at'])  # last_seen_at: still true
        active.append({
            'id': a['key'], 'service': sub.service, 'display_name': sub.display_name, 'severity': a['severity'],
            'kind': a['kind'], 'title': a['title'], 'message': a['message'], 'category': 'subscription',
            'timestamp': obj.first_seen_at.isoformat(),
        })
    if to_create:
        SubscriptionAlert.objects.bulk_create(to_create, ignore_conflicts=True)
    if _hourly('alerts'):
        SubscriptionAlert.purge_expired()
    active.sort(key=lambda x: (x['severity'] != 'CRITICAL', x['timestamp']))
    _alerts_cache.update(at=time.monotonic(), value=list(active))
    return active


def credential_status(sub: ServiceSubscription, spec) -> Dict[str, Any]:
    """Which credential fields are filled in. Secret values are NEVER returned; plain ones (IDs, hosts) are."""
    stored, unreadable = {}, False
    try:
        stored = sub.get_credentials()
    except CredentialsUnreadable:
        unreadable = True
    fields = []
    for f in (spec.fields if spec else ()):
        value = str(stored.get(f.name) or '')
        from_env = bool(not value and f.env and os.getenv(f.env, '').strip())
        fields.append({'name': f.name, 'label': f.label, 'secret': f.secret, 'required': f.required,
                       'set': bool(value), 'from_env': from_env, 'value': '' if f.secret else value})
    return {'fields': fields, 'unreadable': unreadable}


def serialize(sub: ServiceSubscription) -> Dict[str, Any]:
    spec = get_provider(sub.provider)
    _, usable_creds, problem = resolve(sub)

    def dec(v):
        return None if v is None else float(v)

    return {
        'service': sub.service,
        'display_name': sub.display_name,
        'vendor_url': sub.vendor_url,
        'provider': sub.provider,
        'provider_label': spec.label if spec else sub.provider,
        'category': sub.category,
        'category_label': CATEGORY_LABELS.get(sub.category, sub.category),
        'is_monitored': sub.is_monitored,
        'source': 'api' if usable_creds is not None else 'manual',
        'api_supported': bool(spec and not spec.manual),
        'credentials': credential_status(sub, spec),
        'plan': sub.plan,
        'expires_at': sub.expires_at.isoformat() if sub.expires_at else None,
        'balance': dec(sub.balance),
        'balance_unit': sub.balance_unit,
        'seats_total': sub.seats_total,
        'seats_used': sub.seats_used,
        'notes': sub.notes,
        'thresholds': {
            'expiry_warning_days': sub.expiry_warning_days,
            'expiry_critical_days': sub.expiry_critical_days,
            'alert_repeat_hours': sub.alert_repeat_hours,
            'balance_warning': dec(sub.balance_warning),
            'balance_critical': dec(sub.balance_critical),
            'runway_warning_days': sub.runway_warning_days,
            'runway_critical_days': sub.runway_critical_days,
        },
        'last_checked_at': sub.last_checked_at.isoformat() if sub.last_checked_at else None,
        'last_status': sub.last_status,
        'last_error': sub.last_error or (problem or ''),
        **evaluate(sub),
    }
