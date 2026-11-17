"""
Create the Supabase tables for the apps listed in SUPABASE_APPS (default: aws_costs and subscriptions,
next to live_alerts) and copy their existing rows from the default (SQLite) database.

Safe to re-run: tables that exist are left alone and data already in Supabase is never overwritten.
The container runs it on every start, so the tables appear and fill automatically once Supabase works.

    python manage.py copy_to_supabase                  # apps from SUPABASE_APPS
    python manage.py copy_to_supabase --apps aws_costs
    python manage.py copy_to_supabase --dry-run

How rows are matched:
  * AWS snapshots     by id; failed calls and snapshots older than the retention window are not copied.
  * Services          by name (the `service` slug), NOT by id, so ids may differ between the two databases.
                      A service that already exists in Supabase is left untouched (Supabase is the live copy).
  * Balance history   re-linked to the matching Supabase service; duplicates (same service + time) are skipped.
  * Alert records     by alert key.
"""
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.core.management.color import no_style
from django.db import connections
from django.utils import timezone

from alert_store.routers import ALERTS_ALIAS, OPTIONAL_APPS, routed_apps
from aws_costs.models import AwsCostSnapshot
from aws_costs.services.snapshot import is_usable, retention_days
from subscriptions.models import ServiceSubscription, SubscriptionAlert, SubscriptionReading

# Parents before children (foreign keys).
MODELS = [AwsCostSnapshot, ServiceSubscription, SubscriptionReading, SubscriptionAlert]


class Command(BaseCommand):
    help = 'Create the Supabase tables for AWS snapshots / subscriptions and copy existing local data into them'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true')
        parser.add_argument('--apps', help='Comma-separated app labels (default: the optional apps in SUPABASE_APPS)')

    # ------------------------------------------------------------------------------------------------
    def handle(self, *args, **options):
        if ALERTS_ALIAS not in connections.databases:
            raise CommandError('No Supabase database configured (set DATABASE_URL).')
        self.target = connections[ALERTS_ALIAS]
        if self.target.settings_dict == connections['default'].settings_dict:
            raise CommandError('Source and target are the same database.')
        self.dry_run = options['dry_run']

        if options['apps']:
            apps_to_copy = {a.strip() for a in options['apps'].split(',') if a.strip()} & OPTIONAL_APPS
        else:
            apps_to_copy = routed_apps() & OPTIONAL_APPS
        if not apps_to_copy:
            self.stdout.write('Nothing to do: SUPABASE_APPS lists no optional apps.')
            return

        self.missing = set()
        for model in MODELS:
            if model._meta.app_label in apps_to_copy:
                self._ensure_table(model)

        if 'aws_costs' in apps_to_copy:
            self._copy_aws_snapshots()
        if 'subscriptions' in apps_to_copy:
            self._copy_subscriptions()

    # ------------------------------------------------------------------------------------------------
    def _ensure_table(self, model):
        if model._meta.db_table in self.target.introspection.table_names():
            return
        self.stdout.write(f'{model._meta.label}: Supabase table missing - {"would create" if self.dry_run else "creating"} it')
        if self.dry_run:
            self.missing.add(model)
            return
        with self.target.schema_editor() as editor:
            editor.create_model(model)

    def _remote(self, model):
        """Rows already in Supabase (empty when the table does not exist yet, i.e. in a dry run)."""
        return [] if model in self.missing else list(model.objects.using(ALERTS_ALIAS).all())

    def _reset_sequence(self, model):
        """Explicit primary keys were inserted: move the Postgres sequence past them."""
        sql = self.target.ops.sequence_reset_sql(no_style(), [model])
        if sql:
            with self.target.cursor() as cursor:
                for statement in sql:
                    cursor.execute(statement)

    def _done(self, count, noun):
        if count and not self.dry_run:
            self.stdout.write(self.style.SUCCESS(f'  copied {count} {noun}'))

    # ------------------------------------------------------------------------------------------------
    def _copy_aws_snapshots(self):
        rows = list(AwsCostSnapshot.objects.using('default').all())
        existing = {r.pk for r in self._remote(AwsCostSnapshot)}
        # Skip failed-AWS-call rows (a 'success' one with empty data would be served as the latest snapshot once
        # Supabase is in use) and rows the retention rule would delete right away: only snapshots inside the
        # retention window plus the newest good one are copied.
        good = sorted((r for r in rows if is_usable(r)), key=lambda r: r.fetched_at)
        cutoff = timezone.now() - timedelta(days=retention_days())
        newest_good = good[-1].pk if good else None
        usable = [r for r in good if r.fetched_at >= cutoff or r.pk == newest_good]
        if len(rows) - len(usable):
            self.stdout.write(f'  skipping {len(rows) - len(usable)} failed or older-than-retention snapshot(s)')
        new_rows = [r for r in usable if r.pk not in existing]
        self.stdout.write(f'{AwsCostSnapshot._meta.label}: {len(usable)} local, {len(existing)} already in Supabase, {len(new_rows)} to copy')
        if self.dry_run or not new_rows:
            return
        AwsCostSnapshot.objects.using(ALERTS_ALIAS).bulk_create(new_rows, batch_size=200)
        self._reset_sequence(AwsCostSnapshot)
        self._done(len(new_rows), 'AWS cost snapshots')

    def _copy_subscriptions(self):
        local = list(ServiceSubscription.objects.using('default').order_by('pk'))
        remote = {s.service: s for s in self._remote(ServiceSubscription)}
        taken_pks = {s.pk for s in remote.values()}
        id_map = {}  # local service pk -> Supabase service pk
        to_add = []
        for sub in local:
            if sub.service in remote:
                id_map[sub.pk] = remote[sub.service].pk
            else:
                to_add.append(sub)
        self.stdout.write(f'{ServiceSubscription._meta.label}: {len(local)} local, {len(remote)} already in Supabase, {len(to_add)} to copy')
        if not self.dry_run:
            for sub in to_add:
                old_pk = sub.pk
                if sub.pk in taken_pks:
                    sub.pk = None  # that id belongs to a different service in Supabase: let the database pick one
                sub._state.adding = True
                sub.save(using=ALERTS_ALIAS, force_insert=True)
                taken_pks.add(sub.pk)
                id_map[old_pk] = sub.pk
            if to_add:
                self._reset_sequence(ServiceSubscription)
            self._done(len(to_add), 'services')

        # balance history, re-linked to the matching Supabase service
        have = {(r.subscription_id, r.recorded_at) for r in self._remote(SubscriptionReading)}
        new_readings = []
        for rd in SubscriptionReading.objects.using('default').order_by('recorded_at'):
            target_id = id_map.get(rd.subscription_id)
            if target_id is None or (target_id, rd.recorded_at) in have:
                continue
            new_readings.append(SubscriptionReading(subscription_id=target_id, recorded_at=rd.recorded_at,
                                                    balance=rd.balance, seats_used=rd.seats_used, source=rd.source))
        self.stdout.write(f'{SubscriptionReading._meta.label}: {len(new_readings)} to copy')
        if new_readings and not self.dry_run:
            SubscriptionReading.objects.using(ALERTS_ALIAS).bulk_create(new_readings, batch_size=200)
            self._reset_sequence(SubscriptionReading)
            self._done(len(new_readings), 'readings')

        # alert records, by alert key
        have_keys = {a.alert_key for a in self._remote(SubscriptionAlert)}
        new_alerts = [SubscriptionAlert(alert_key=a.alert_key, service=a.service, kind=a.kind, severity=a.severity, title=a.title,
                                        message=a.message, first_seen_at=a.first_seen_at)
                      for a in SubscriptionAlert.objects.using('default').all() if a.alert_key not in have_keys]
        self.stdout.write(f'{SubscriptionAlert._meta.label}: {len(new_alerts)} to copy')
        if new_alerts and not self.dry_run:
            SubscriptionAlert.objects.using(ALERTS_ALIAS).bulk_create(new_alerts, batch_size=200)
            self._reset_sequence(SubscriptionAlert)
            self._done(len(new_alerts), 'alert records')
