from django.db import migrations, models

# provider key and category for the four services created by the first version of this feature
LEGACY = {
    'gupshup': ('gupshup', 'sms'),
    'zoho_mail': ('zoho_mail', 'email_business'),
    'ms_teams': ('microsoft_365', 'collaboration'),
    'read_ai': ('read_ai', 'ai_tools'),
}

DEFAULT_SERVICES = [
    ('gupshup', 'Gupshup SMS', 'https://enterprise.smsgupshup.com', 'INR'),
    ('zoho_mail', 'Zoho Mail', 'https://mailadmin.zoho.in', ''),
    ('ms_teams', 'Microsoft Teams', 'https://admin.microsoft.com/#/subscriptions', ''),
    ('read_ai', 'Read.ai', 'https://app.read.ai', ''),
]


def forwards(apps, schema_editor):
    Model = apps.get_model('subscriptions', 'ServiceSubscription')
    db = schema_editor.connection.alias
    manager = Model.objects.using(db)
    if db == 'default' and not manager.exists():
        # Fresh install: start with the four services this deployment has always monitored. Only the local
        # database is seeded; Supabase receives them through `copy_to_supabase` so the two never hold
        # different copies of the same defaults.
        for slug, name, url, unit in DEFAULT_SERVICES:
            provider, category = LEGACY[slug]
            manager.create(service=slug, display_name=name, vendor_url=url, balance_unit=unit,
                           provider=provider, category=category)
    for slug, (provider, category) in LEGACY.items():
        manager.filter(service=slug, provider='manual_other').update(provider=provider, category=category)
    # New default: critical alerts start 2 days before expiry (was 7). Only rows still on the old default.
    manager.filter(expiry_critical_days=7).update(expiry_critical_days=2)


class Migration(migrations.Migration):

    dependencies = [
        ('subscriptions', '0002_subscriptionalert'),
    ]

    operations = [
        migrations.AddField(model_name='servicesubscription', name='provider',
                            field=models.CharField(default='manual_other', help_text='Key in subscriptions.providers catalog', max_length=50)),
        migrations.AddField(model_name='servicesubscription', name='category',
                            field=models.CharField(default='other', max_length=50)),
        migrations.AddField(model_name='servicesubscription', name='is_monitored',
                            field=models.BooleanField(db_index=True, default=True, help_text='Shown on the Subscriptions page and alerted on')),
        migrations.AddField(model_name='servicesubscription', name='credentials_encrypted',
                            field=models.TextField(blank=True, default='', help_text='Fernet-encrypted JSON of vendor credentials')),
        migrations.AddField(model_name='servicesubscription', name='alert_repeat_hours',
                            field=models.IntegerField(default=6, help_text='Critical alerts re-trigger every N hours (0 = once)')),
        migrations.AlterField(model_name='servicesubscription', name='expiry_critical_days',
                              field=models.IntegerField(default=2, help_text='Critical alerts start this many days before expiry')),
        migrations.AlterField(model_name='servicesubscription', name='service',
                              field=models.CharField(help_text='URL-safe unique id of this service entry', max_length=50, unique=True)),
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
