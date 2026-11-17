"""
Encrypted storage for vendor credentials entered in Settings.

Credentials are stored as one Fernet token (AES-128-CBC + HMAC) per service, so a leaked database
(including Supabase) does not expose the keys. The encryption key comes from
SUBSCRIPTIONS_ENCRYPTION_KEY (a Fernet key: `python -c "from cryptography.fernet import Fernet;
print(Fernet.generate_key().decode())"`). If it is not set, a key is derived from Django's SECRET_KEY so the
feature still works - but then changing SECRET_KEY makes stored credentials unreadable (the page then asks
you to re-enter them), so set a dedicated key in production.
"""
import base64
import hashlib
import json
import logging
import os
from typing import Dict

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings

logger = logging.getLogger(__name__)


class CredentialsUnreadable(Exception):
    """Stored credentials cannot be decrypted (key changed or data corrupted)."""


def _fernet() -> Fernet:
    configured = os.getenv('SUBSCRIPTIONS_ENCRYPTION_KEY', '').strip()
    if configured:
        try:
            return Fernet(configured.encode())
        except ValueError as exc:
            raise CredentialsUnreadable('SUBSCRIPTIONS_ENCRYPTION_KEY is not a valid Fernet key') from exc
    digest = hashlib.sha256(('subscriptions-credentials:' + settings.SECRET_KEY).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def using_dedicated_key() -> bool:
    return bool(os.getenv('SUBSCRIPTIONS_ENCRYPTION_KEY', '').strip())


def encrypt_credentials(values: Dict[str, str]) -> str:
    if not values:
        return ''
    return _fernet().encrypt(json.dumps(values).encode()).decode()


def decrypt_credentials(token: str) -> Dict[str, str]:
    if not token:
        return {}
    try:
        return json.loads(_fernet().decrypt(token.encode()).decode())
    except InvalidToken as exc:
        raise CredentialsUnreadable('Stored credentials cannot be decrypted with the current key') from exc
