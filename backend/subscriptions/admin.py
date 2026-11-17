from django.contrib import admin

from .models import ServiceSubscription, SubscriptionReading


@admin.register(ServiceSubscription)
class ServiceSubscriptionAdmin(admin.ModelAdmin):
    list_display = ('display_name', 'plan', 'expires_at', 'balance', 'balance_unit', 'last_status', 'last_checked_at')
    readonly_fields = ('last_checked_at', 'last_status', 'last_error', 'raw', 'updated_at')


@admin.register(SubscriptionReading)
class SubscriptionReadingAdmin(admin.ModelAdmin):
    list_display = ('subscription', 'recorded_at', 'balance', 'seats_used', 'source')
    list_filter = ('subscription', 'source')
