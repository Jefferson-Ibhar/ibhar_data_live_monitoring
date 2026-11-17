from datetime import timedelta

from django.db import models
from django.utils import timezone


class ServiceSubscription(models.Model):
    """
    One row per monitored third-party service (Gupshup SMS, Zoho Mail,
    Microsoft Teams, Read.ai).

    `plan`, `expires_at`, `balance`, `seats_*` hold the CURRENT values. They are
    overwritten by the provider API on every successful refresh; for services
    without an API (or not configured) they are entered manually from the
    Subscriptions page / Django admin and left untouched by refreshes.
    """

    SERVICE_GUPSHUP = 'gupshup'
    SERVICE_ZOHO_MAIL = 'zoho_mail'
    SERVICE_MS_TEAMS = 'ms_teams'
    SERVICE_READ_AI = 'read_ai'

    STATUS_OK = 'ok'
    STATUS_ERROR = 'error'
    STATUS_MANUAL = 'manual'
    STATUS_CHOICES = [
        (STATUS_OK, 'Fetched from API'),
        (STATUS_ERROR, 'API error'),
        (STATUS_MANUAL, 'Manual entry'),
    ]

    service = models.CharField(max_length=50, unique=True, help_text='URL-safe unique id of this service entry')
    display_name = models.CharField(max_length=100)
    vendor_url = models.URLField(blank=True, default='', help_text='Billing / admin console link')

    # Dynamic services: which catalog provider this is, where it is grouped, whether it is shown / monitored
    provider = models.CharField(max_length=50, default='manual_other', help_text='Key in subscriptions.providers catalog')
    category = models.CharField(max_length=50, default='other')
    is_monitored = models.BooleanField(default=True, db_index=True, help_text='Shown on the Subscriptions page and alerted on')
    credentials_encrypted = models.TextField(blank=True, default='', help_text='Fernet-encrypted JSON of vendor credentials')

    # Current values
    plan = models.CharField(max_length=255, blank=True, default='')
    expires_at = models.DateTimeField(null=True, blank=True, help_text='Plan expiry / renewal date')
    balance = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    balance_unit = models.CharField(max_length=20, blank=True, default='', help_text='e.g. INR, USD, credits, SMS')
    seats_total = models.IntegerField(null=True, blank=True)
    seats_used = models.IntegerField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')

    # Thresholds
    expiry_warning_days = models.IntegerField(default=30)
    expiry_critical_days = models.IntegerField(default=2, help_text='Critical alerts start this many days before expiry')
    balance_warning = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    balance_critical = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    runway_warning_days = models.IntegerField(default=14, help_text='Warn when balance lasts fewer days at current burn rate')
    runway_critical_days = models.IntegerField(default=5)
    alert_repeat_hours = models.IntegerField(default=6, help_text='Critical alerts re-trigger every N hours (0 = once)')

    # Refresh bookkeeping
    last_checked_at = models.DateTimeField(null=True, blank=True)
    last_status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_MANUAL)
    last_error = models.TextField(blank=True, default='')
    raw = models.JSONField(default=dict, blank=True, help_text='Last raw API response (debugging)')

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return self.display_name

    def get_credentials(self):
        """Decrypted credentials dict; raises CredentialsUnreadable when the key changed."""
        from .crypto import decrypt_credentials
        return decrypt_credentials(self.credentials_encrypted)

    def set_credentials(self, values):
        from .crypto import encrypt_credentials
        self.credentials_encrypted = encrypt_credentials(values)


class SubscriptionReading(models.Model):
    """History of balance / seat readings, used to derive the burn rate."""

    subscription = models.ForeignKey(ServiceSubscription, on_delete=models.CASCADE, related_name='readings')
    recorded_at = models.DateTimeField(default=timezone.now, db_index=True)
    balance = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    seats_used = models.IntegerField(null=True, blank=True)
    source = models.CharField(max_length=20, default='api')

    class Meta:
        ordering = ['-recorded_at']


class SubscriptionAlert(models.Model):
    """
    An alert raised for a service (expiring, low balance, ...). `alert_key` is
    stable per condition (service + kind + level + renewal/top-up cycle), so:
      * an acknowledgement (stored by alert_key in the shared alert store)
        sticks until the situation changes (e.g. warning -> critical) or the
        plan is renewed / balance topped up;
      * `first_seen_at` gives a stable timestamp for the Alerts page.
    Alerts that are no longer true simply stop being returned; rows are purged
    after RETENTION_DAYS like hospital alerts.
    """
    RETENTION_DAYS = 20

    alert_key = models.CharField(max_length=255, unique=True)
    service = models.CharField(max_length=50, db_index=True)
    kind = models.CharField(max_length=30)
    severity = models.CharField(max_length=20)
    title = models.CharField(max_length=255)
    message = models.TextField(blank=True, default='')
    first_seen_at = models.DateTimeField(default=timezone.now, db_index=True)
    last_seen_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-first_seen_at']

    @classmethod
    def purge_expired(cls):
        """Delete alerts not re-confirmed for RETENTION_DAYS (condition resolved long ago)."""
        cutoff = timezone.now() - timedelta(days=cls.RETENTION_DAYS)
        return cls.objects.filter(last_seen_at__lt=cutoff).delete()
