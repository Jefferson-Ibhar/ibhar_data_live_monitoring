"""
Refresh third-party subscription / balance data (Gupshup, Zoho Mail, Microsoft Teams).

The page also auto-refreshes stale data on load, but a cron job keeps the
balance history (burn rate) accurate even when nobody opens the page:

    0 */2 * * * cd /path/to/backend && python manage.py refresh_subscriptions --force

All vendor APIs used are free of charge (rate-limited only).
"""
from django.core.management.base import BaseCommand

from subscriptions.services import evaluate, refresh_all


class Command(BaseCommand):
    help = 'Refresh subscription expiry / balance data from vendor APIs'

    def add_arguments(self, parser):
        parser.add_argument('--force', action='store_true', help='Ignore the refresh interval')

    def handle(self, *args, **options):
        for sub in refresh_all(force=options['force']):
            result = evaluate(sub)
            line = f"{sub.display_name:<18} [{sub.last_status:<6}] severity={result['severity']}"
            if result['reasons']:
                line += ' – ' + '; '.join(result['reasons'])
            self.stdout.write(line)
