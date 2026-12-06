"""Isolated local frontend-audit settings.

All mutable state lives under /tmp/bnusparks_audit so the repository's data/
directory is never opened or modified.
"""

import os
from pathlib import Path

os.environ.setdefault("SECRET_KEY", "bnusparks-local-audit-only")

from bnusparks.settings import *  # noqa: E402,F401,F403

AUDIT_ROOT = Path("/tmp/bnusparks_audit")
AUDIT_ROOT.mkdir(parents=True, exist_ok=True)

DATABASES["default"]["NAME"] = AUDIT_ROOT / "db.sqlite3"
MEDIA_ROOT = AUDIT_ROOT / "materials"
MEDIA_ROOT.mkdir(parents=True, exist_ok=True)
STATIC_ROOT = AUDIT_ROOT / "staticfiles"
GROUP_QR_DIR = AUDIT_ROOT / "group-qr"
GROUP_QR_DIR.mkdir(parents=True, exist_ok=True)

DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1"]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# The base settings define no filesystem logging handlers; keep it that way.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "WARNING"},
}
