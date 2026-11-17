from django.urls import path

from .views import (
    admin_check_view, catalog_view, subscription_alerts_view, subscription_collection_view,
    subscription_detail_view, subscription_refresh_view, test_connection_view,
)

app_name = 'subscriptions'

# Fixed paths first: '<service>/' would otherwise swallow them.
urlpatterns = [
    path('', subscription_collection_view, name='list'),
    path('catalog/', catalog_view, name='catalog'),
    path('alerts/', subscription_alerts_view, name='alerts'),
    path('refresh/', subscription_refresh_view, name='refresh'),
    path('admin-check/', admin_check_view, name='admin-check'),
    path('test/', test_connection_view, name='test'),
    path('<str:service>/', subscription_detail_view, name='update'),
]
