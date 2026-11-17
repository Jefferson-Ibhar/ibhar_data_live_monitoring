import logging
import os
import sys
import threading
import time

from django.apps import AppConfig

logger = logging.getLogger(__name__)

WORKER_CHECK_SECONDS = 600


def _background_refresh_worker():
    """
    Keeps balances / expiry dates fresh (and the burn-rate history growing) even when
    nobody has the Subscriptions page open. refresh_all() only calls vendor APIs for
    services whose last check is older than SUBSCRIPTIONS_REFRESH_MINUTES, so waking
    every 10 minutes costs nothing (vendor APIs are free anyway).
    """
    time.sleep(30)  # grace period after startup
    while True:
        try:
            from subscriptions.services import refresh_all
            refresh_all(force=False)
        except Exception as exc:
            logger.warning('Background subscription refresh failed: %s', exc)
        time.sleep(WORKER_CHECK_SECONDS)


class SubscriptionsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'subscriptions'
    verbose_name = 'Third-party Service Subscriptions'

    def ready(self):
        skip_commands = {'migrate', 'makemigrations', 'collectstatic', 'shell', 'test', 'createsuperuser',
                         'refresh_subscriptions', 'copy_to_supabase'}
        if any(cmd in sys.argv for cmd in skip_commands):
            return
        if os.environ.get('RUN_MAIN') == 'true' or 'manage.py' not in sys.argv or 'runserver' in sys.argv:
            threading.Thread(target=_background_refresh_worker, daemon=True, name='SubscriptionsRefreshWorker').start()
            logger.info('SubscriptionsRefreshWorker started.')
