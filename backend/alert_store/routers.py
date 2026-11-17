import logging
import time

from django.apps import apps
from django.conf import settings
from django.db import connections

logger = logging.getLogger(__name__)

APP_LABEL = 'alert_store'
ALERTS_ALIAS = 'alerts'

# Apps that may live in the Supabase database in addition to alert_store.
# Which of them actually do is controlled by SUPABASE_APPS (default: aws_costs).
OPTIONAL_APPS = {'aws_costs', 'subscriptions'}

READY_TTL_SECONDS = 60
_ready_cache = {}  # app_label -> (is_ready, checked_at)


def _alerts_alias():
    """Use the Supabase "alerts" database when configured, else the default DB."""
    return ALERTS_ALIAS if ALERTS_ALIAS in settings.DATABASES else 'default'


def routed_apps():
    """alert_store is always routed; aws_costs / subscriptions when listed in SUPABASE_APPS."""
    extra = {a for a in getattr(settings, 'SUPABASE_APPS', []) if a in OPTIONAL_APPS}
    return {APP_LABEL} | extra


def supabase_ready(app_label):
    """
    True when the Supabase DB is reachable AND already has every table of `app_label`.
    Cached for READY_TTL_SECONDS so the check costs one cheap query a minute at most.

    Optional apps (AWS snapshots, subscriptions) use this to fall back to the local database
    instead of failing every request while Supabase is down, its password is wrong, or its
    tables have not been created yet. alert_store is unchanged: it always uses Supabase.
    """
    now = time.monotonic()
    cached = _ready_cache.get(app_label)
    if cached and now - cached[1] < READY_TTL_SECONDS:
        return cached[0]
    ready = False
    try:
        connection = connections[ALERTS_ALIAS]
        existing = set(connection.introspection.table_names())
        needed = {m._meta.db_table for m in apps.get_app_config(app_label).get_models()}
        missing = needed - existing
        ready = not missing
        if missing:
            logger.warning('Supabase is missing tables %s for %s - using the local database. '
                           'Run "python manage.py copy_to_supabase" to create them.', sorted(missing), app_label)
    except Exception as exc:
        logger.warning('Supabase unreachable for %s (%s) - using the local database.', app_label, str(exc).strip()[:160])
        try:
            connections[ALERTS_ALIAS].close()
        except Exception:
            pass
    _ready_cache[app_label] = (ready, now)
    return ready


def _target_db(app_label):
    """Database for an app's reads/writes, or None to leave the choice to Django (default)."""
    if app_label == APP_LABEL:
        return _alerts_alias()
    if app_label in routed_apps():
        alias = _alerts_alias()
        if alias == 'default':
            return 'default'
        return alias if supabase_ready(app_label) else 'default'
    return None


class AlertStoreRouter:
    """
    Sends alert_store models to the Supabase database (alias "alerts") and keeps every other app
    on the default database. aws_costs (and subscriptions, when listed in SUPABASE_APPS) also go
    to Supabase - the same database and schema as live_alerts - but only while it is reachable
    and has their tables; otherwise they transparently use the default database.
    """

    def db_for_read(self, model, **hints):
        return _target_db(model._meta.app_label)

    def db_for_write(self, model, **hints):
        return _target_db(model._meta.app_label)

    def allow_relation(self, obj1, obj2, **hints):
        return None

    def allow_migrate(self, db, app_label, model_name=None, **hints):
        if app_label == APP_LABEL:
            return db == _alerts_alias()
        if app_label in OPTIONAL_APPS:
            # Tables exist in BOTH databases: Supabase is the primary store and the local DB is the
            # fallback. (Django also records a migration as applied when the router skipped it, so
            # skipping either side would leave "applied" migrations without tables.)
            return True
        if db == ALERTS_ALIAS:
            return False
        return None
