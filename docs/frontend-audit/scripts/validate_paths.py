#!/usr/bin/env python3
"""Print and enforce the audit settings' mutable paths before migration."""

import os
from pathlib import Path

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings_audit")

import django  # noqa: E402

django.setup()
from django.conf import settings  # noqa: E402


def main():
    paths = {
        "DATABASES.default.NAME": settings.DATABASES["default"]["NAME"],
        "MEDIA_ROOT": settings.MEDIA_ROOT,
        "STATIC_ROOT": settings.STATIC_ROOT,
        "GROUP_QR_DIR": settings.GROUP_QR_DIR,
        "derived login log": Path(settings.MEDIA_ROOT).parent / "logs" / "login_ips.jsonl",
    }
    for key, value in paths.items():
        print(f"{key}: {value}")
    bad = []
    for key, value in paths.items():
        text = str(value)
        if "/Users/neun/AI/myweb/data" in text or text == "/Users/neun/AI/myweb/db.sqlite3" or not text.startswith("/tmp/bnusparks_audit"):
            bad.append((key, text))
    handlers = getattr(settings, "LOGGING", {}).get("handlers", {})
    for name, handler in handlers.items():
        filename = handler.get("filename")
        if filename:
            print(f"LOGGING.handlers.{name}.filename: {filename}")
            if not str(filename).startswith("/tmp/bnusparks_audit"):
                bad.append((f"LOGGING.handlers.{name}.filename", str(filename)))
    if bad:
        for key, value in bad:
            print(f"UNSAFE {key}: {value}")
        raise SystemExit(2)
    print("PATH_CHECK_OK")


if __name__ == "__main__":
    main()
