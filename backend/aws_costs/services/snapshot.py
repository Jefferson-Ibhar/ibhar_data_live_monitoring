import logging
import os
import threading
from datetime import timedelta
from typing import Any, Dict, Optional
from django.utils import timezone

from aws_costs.models import AwsCostSnapshot
from aws_costs.services.factory import get_provider

logger = logging.getLogger(__name__)

_snapshot_lock = threading.Lock()


TWICE_DAILY_MIN_INTERVAL = timedelta(hours=12)


# --------------------------------------------------------------------------
# Retention
# --------------------------------------------------------------------------
# The dashboard only ever reads the NEWEST good snapshot, so older rows are just a short debugging
# buffer. Rows older than AWS_SNAPSHOT_RETENTION_DAYS (default 7) are deleted after every refresh,
# EXCEPT the newest good snapshot, which is always kept however old it is: if AWS credentials break
# for more than a week, the last good data must stay on screen instead of being purged.
def retention_days() -> int:
    try:
        return max(1, int(os.getenv("AWS_SNAPSHOT_RETENTION_DAYS", "7")))
    except ValueError:
        return 7


def is_usable(snapshot: AwsCostSnapshot) -> bool:
    """A real snapshot: success status and no failed-AWS-call marker in its daily data."""
    payload = snapshot.payload or {}
    return snapshot.status == "success" and not (payload.get("daily") or {}).get("error")


def latest_good_snapshot() -> Optional[AwsCostSnapshot]:
    for snapshot in AwsCostSnapshot.objects.filter(status="success")[:20]:
        if is_usable(snapshot):
            return snapshot
    return None


def purge_old_snapshots(days: Optional[int] = None) -> int:
    """Delete snapshots older than the retention window except the newest good one. Returns rows deleted."""
    cutoff = timezone.now() - timedelta(days=days or retention_days())
    keep = latest_good_snapshot()
    old = AwsCostSnapshot.objects.filter(fetched_at__lt=cutoff)
    if keep is not None:
        old = old.exclude(pk=keep.pk)
    deleted, _ = old.delete()
    if deleted:
        logger.info(f"Purged {deleted} AWS cost snapshot(s) older than {days or retention_days()} days "
                    f"(kept newest good snapshot ID={keep.id if keep else None})")
    return deleted


def _purge_quietly() -> None:
    try:
        purge_old_snapshots()
    except Exception:
        logger.warning("AWS snapshot retention purge failed", exc_info=True)


def build_snapshot_payload(provider=None) -> Dict[str, Any]:
    """
    Executes real provider calls (CE daily 30d, CE forecast, EC2/RDS/Lambda resources, DB health)
    and aggregates them into a single snapshot dictionary.
    Only 1-2 Cost Explorer calls are made across this entire payload generation.
    """
    if provider is None:
        provider = get_provider()

    daily = provider.get_daily_cost()
    # The provider swallows AWS errors into {"status": "error", "error": ...}. Never persist that as a
    # "successful" snapshot: it would replace the last good one with zeros (e.g. after a key is revoked).
    # Raising here makes refresh_aws_cost_snapshot() keep serving the last good snapshot.
    if isinstance(daily, dict) and daily.get("status") == "error":
        raise RuntimeError(f"AWS Cost Explorer query failed: {daily.get('error')}")
    by_service_7d = provider.get_cost_by_service()
    # `raw_response` is an exact copy of `daily` (about half of the stored row) and nothing reads it:
    # the dashboard uses by_service_7d["services"] and the 30-day trend from `daily`.
    if isinstance(by_service_7d, dict):
        by_service_7d.pop("raw_response", None)
    forecast = provider.get_forecast()
    resources = provider.get_running_resources()
    health = provider.get_integration_health()
    summary = provider.get_summary()

    now = timezone.now()
    now_str = now.strftime("%Y-%m-%d %H:%M:%S UTC")
    summary["last_updated"] = now_str
    summary["fetched_at"] = now.isoformat()

    return {
        "daily": daily,
        "by_service_7d": by_service_7d,
        "forecast": forecast,
        "resources": resources,
        "health": health,
        "summary": summary,
        "fetched_at": now.isoformat(),
        "last_updated": now_str,
    }


def refresh_aws_cost_snapshot(source: str = "scheduled", force: bool = False) -> AwsCostSnapshot:
    """
    Refreshes the AWS Cost Snapshot. Thread-safe with a lock to prevent concurrent CE calls.
    Returns the newly created or latest good AwsCostSnapshot.
    Enforces a strict twice-daily limit (12 hours) unless force=True.
    """
    with _snapshot_lock:
        now = timezone.now()
        latest_good = AwsCostSnapshot.objects.filter(status="success").first()

        # Hard guard: Ensure AWS Cost Explorer API is called at most twice daily (every 12 hours)
        if not force and latest_good and (now - latest_good.fetched_at) < TWICE_DAILY_MIN_INTERVAL:
            elapsed_hours = (now - latest_good.fetched_at).total_seconds() / 3600
            logger.info(
                f"Skipping AWS API call: snapshot ID={latest_good.id} was taken {elapsed_hours:.1f}h ago. "
                f"Strict policy: API called at most twice daily (every 12h)."
            )
            return latest_good

        provider = get_provider()
        try:
            payload = build_snapshot_payload(provider)
            snapshot = AwsCostSnapshot.objects.create(
                payload=payload,
                source=source,
                status="success"
            )
            logger.info(f"Successfully created AWS Cost snapshot ID={snapshot.id} (source={source})")
            _purge_quietly()
            return snapshot
        except Exception as e:
            logger.error(f"Failed to refresh AWS Cost snapshot: {e}", exc_info=True)
            if latest_good:
                logger.warning(f"Keeping existing successful snapshot ID={latest_good.id}")
                _purge_quietly()
                return latest_good

            # Create fallback error snapshot if no prior snapshot exists
            snapshot = AwsCostSnapshot.objects.create(
                payload={},
                source=source,
                status="error",
                error_message=str(e)
            )
            _purge_quietly()
            return snapshot


def get_or_create_latest_snapshot() -> Optional[AwsCostSnapshot]:
    """
    Retrieves the latest successful snapshot, or triggers a refresh if no snapshot exists
    or if the current snapshot is >= 12 hours old (strictly twice a day).
    Guarded by lock to avoid concurrent bootstrap queries.
    """
    latest = AwsCostSnapshot.objects.filter(status="success").first()
    if latest is not None:
        # If older than 12 hours, auto-refresh strictly twice daily
        if timezone.now() - latest.fetched_at >= TWICE_DAILY_MIN_INTERVAL:
            logger.info("Latest AWS Cost snapshot is older than 12 hours. Refreshing twice-daily snapshot...")
            return refresh_aws_cost_snapshot(source="auto_twice_daily")
        return latest
    return refresh_aws_cost_snapshot(source="bootstrap")
