"""
Remove stored live_alerts rows that match the ignore patterns (default TEST-FAULT-).

Dry run (default, read-only):
    python manage.py purge_ignored_alerts --hospital HC1807
Delete exactly the reviewed ids, in one transaction:
    python manage.py purge_ignored_alerts --hospital HC1807 --delete-ids 1,2,3

Rows may reappear until the source (Ibhar) purges its records; re-run the dry run, review, then delete.
"""
from collections import Counter

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q

from alert_store.models import LiveAlert
from hospitals.live_sync_service import get_ignore_error_patterns


class Command(BaseCommand):
    help = "Dry-run (default) or delete live_alerts rows matching IGNORE_ERROR_PATTERNS."

    def add_arguments(self, parser):
        parser.add_argument("--hospital", default="HC1807")
        parser.add_argument("--pattern", action="append", help="Override patterns (repeatable)")
        parser.add_argument("--delete-ids", help="Comma separated ids to delete (must all still match)")

    def handle(self, *args, **opts):
        patterns = opts["pattern"] or get_ignore_error_patterns()
        if not patterns:
            raise CommandError("No ignore patterns configured.")
        q = Q()
        for p in patterns:
            for f in ("insert_sql", "update_sql", "general_sql", "message"):
                q |= Q(**{f"{f}__icontains": p})
        qs = LiveAlert.objects.filter(q, hospital_code=opts["hospital"]).order_by("id")
        rows = list(qs)

        if opts["delete_ids"]:
            ids = [int(i) for i in opts["delete_ids"].split(",") if i.strip()]
            matched = {r.id for r in rows}
            stray = [i for i in ids if i not in matched]
            if stray:
                raise CommandError(f"Refusing: ids not matching the patterns/hospital: {stray}")
            with transaction.atomic(using=qs.db):
                deleted, _ = LiveAlert.objects.filter(id__in=ids).delete()
            self.stdout.write(f"Deleted {deleted} rows. ids={ids}")
            return

        self.stdout.write(f"DRY RUN hospital={opts['hospital']} patterns={patterns} matches={len(rows)}")
        for cat, n in sorted(Counter(r.category for r in rows).items()):
            self.stdout.write(f"  {cat or '(none)'}: {n}")
        for r in rows:
            self.stdout.write(f"{r.id}\t{r.hospital_code}\t{r.category}\t{r.error_time}\tack={r.is_acknowledged}\t{r.alert_key[:60]}")
