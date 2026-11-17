from datetime import timedelta
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from aws_costs.models import AwsCostSnapshot
from aws_costs.services.snapshot import build_snapshot_payload, purge_old_snapshots, refresh_aws_cost_snapshot

GOOD = {"daily": {"ResultsByTime": [{"x": 1}]}, "summary": {"mtd_cost": 271.03}}
FAILED = {"daily": {"ResultsByTime": [], "status": "error", "error": "bad token"}, "summary": {"mtd_cost": 0}}


def make(days_old, status="success", payload=None, source="t"):
    s = AwsCostSnapshot.objects.create(payload=GOOD if payload is None else payload, status=status, source=source)
    AwsCostSnapshot.objects.filter(pk=s.pk).update(fetched_at=timezone.now() - timedelta(days=days_old))
    return s


class RetentionTests(TestCase):
    def test_old_rows_deleted_recent_rows_kept(self):
        recent, newest = make(2), make(1)
        old, older_err = make(9), make(20, status="error", payload={})
        deleted = purge_old_snapshots()
        self.assertEqual(deleted, 2)
        self.assertEqual(set(AwsCostSnapshot.objects.values_list("pk", flat=True)), {recent.pk, newest.pk})

    def test_newest_good_snapshot_survives_even_when_old(self):
        # AWS credentials broken for 2 weeks: the last good data must stay on screen.
        last_good = make(14)
        make(30)
        make(10, status="error", payload={})
        purge_old_snapshots()
        self.assertEqual([s.pk for s in AwsCostSnapshot.objects.all()], [last_good.pk])

    def test_failed_payload_marked_success_is_never_the_one_kept(self):
        real = make(10)
        zero = make(8, payload=FAILED)  # legacy row: status success but empty failed-call data, newer than `real`
        purge_old_snapshots()
        self.assertEqual([s.pk for s in AwsCostSnapshot.objects.all()], [real.pk])

    def test_retention_days_is_configurable(self):
        keep, drop = make(2), make(4)
        with mock.patch.dict("os.environ", {"AWS_SNAPSHOT_RETENTION_DAYS": "3"}):
            purge_old_snapshots()
        self.assertEqual([s.pk for s in AwsCostSnapshot.objects.all()], [keep.pk])

    def test_refresh_triggers_purge_and_stores_no_duplicate_raw_response(self):
        make(12)
        make(9)

        class Provider:
            def get_daily_cost(self, *a, **k): return {"ResultsByTime": [{"d": 1}]}
            def get_cost_by_service(self, *a, **k): return {"services": [{"service": "S3"}], "raw_response": {"big": "copy"}}
            def get_forecast(self): return {}
            def get_running_resources(self): return []
            def get_integration_health(self): return {}
            def get_summary(self): return {"mtd_cost": 1.0}

        payload = build_snapshot_payload(Provider())
        self.assertNotIn("raw_response", payload["by_service_7d"])
        self.assertEqual(payload["by_service_7d"]["services"], [{"service": "S3"}])

        with mock.patch("aws_costs.services.snapshot.get_provider", return_value=Provider()):
            fresh = refresh_aws_cost_snapshot(source="test", force=True)
        self.assertEqual([s.pk for s in AwsCostSnapshot.objects.all()], [fresh.pk])  # old rows purged, newest kept


@override_settings(AWS_COST_MODE='real')
class ThirtyDayChartTests(TestCase):
    """The 30-day cost chart reads `daily` from the newest good snapshot only."""

    def test_chart_data_unchanged_after_purge(self):
        from datetime import date

        days = [{"TimePeriod": {"Start": str(date(2026, 10, 12) + timedelta(days=i))},
                 "Groups": [{"Keys": ["Amazon S3"], "Metrics": {"UnblendedCost": {"Amount": str(i), "Unit": "USD"}}}]}
                for i in range(31)]
        make(20, payload={"daily": {"ResultsByTime": days[:10]}, "summary": {}})  # old, partial window
        make(9)
        newest = make(0, payload={"daily": {"ResultsByTime": days}, "summary": {"mtd_cost": 1.0}})
        before = self.client.get('/aws-costs/api/daily/?days=30').json()["results"]
        self.assertEqual(purge_old_snapshots(), 2)
        after = self.client.get('/aws-costs/api/daily/?days=30').json()["results"]
        self.assertEqual(len(after), 30)
        self.assertEqual(after, before)
        self.assertEqual(after, days[-30:])
        self.assertEqual(AwsCostSnapshot.objects.get().pk, newest.pk)
