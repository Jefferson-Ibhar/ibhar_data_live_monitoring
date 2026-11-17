from unittest import mock

from django.test import TestCase, override_settings

from aws_costs.models import AwsCostSnapshot
from aws_costs.services.snapshot import refresh_aws_cost_snapshot


class FailingProvider:
    """Mimics AWSCostProvider after boto3 rejects the credentials: errors are returned, not raised."""

    def get_daily_cost(self, *a, **k):
        return {"ResultsByTime": [], "error": "The security token included in the request is invalid.", "status": "error"}

    def __getattr__(self, name):  # any other provider call must never be reached
        raise AssertionError(f"{name} should not be called after a failed daily query")


@override_settings(AWS_COST_MODE='real')
class SnapshotFailureTests(TestCase):
    def test_failed_aws_call_keeps_last_good_snapshot(self):
        good = AwsCostSnapshot.objects.create(payload={"summary": {"mtd_cost": 271.03}}, status="success")
        AwsCostSnapshot.objects.filter(pk=good.pk).update(fetched_at=good.fetched_at.replace(year=2020))  # stale
        with mock.patch('aws_costs.services.snapshot.get_provider', return_value=FailingProvider()):
            result = refresh_aws_cost_snapshot(source="test")
        self.assertEqual(result.pk, good.pk)
        self.assertEqual(AwsCostSnapshot.objects.filter(status="success").count(), 1)  # no zero snapshot stored
        self.assertEqual(AwsCostSnapshot.objects.filter(status="success").first().payload["summary"]["mtd_cost"], 271.03)

    def test_failed_first_ever_call_is_stored_as_error_not_success(self):
        with mock.patch('aws_costs.services.snapshot.get_provider', return_value=FailingProvider()):
            result = refresh_aws_cost_snapshot(source="test")
        self.assertEqual(result.status, "error")
        self.assertIn("security token", result.error_message)
