# Frontend audit local runbook

Run from the repository root. These commands use only `/tmp/bnusparks_audit/` for mutable state.

```bash
export PYTHONPATH="$PWD/docs/frontend-audit/scripts:$PWD"
export DJANGO_SETTINGS_MODULE=settings_audit

python3 docs/frontend-audit/scripts/validate_paths.py
python3 manage.py migrate --settings=settings_audit
python3 docs/frontend-audit/scripts/seed_audit.py
python3 manage.py runserver 127.0.0.1:8765 --settings=settings_audit --noreload
```

`--noreload` is optional; the fixed `/tmp` root also works with the default reloader because it is not a `TemporaryDirectory`. In a second shell, with the same two environment variables if desired:

```bash
python3 docs/frontend-audit/scripts/collect.py --shots --workers 4
```

Useful debug forms:

```bash
python3 docs/frontend-audit/scripts/collect.py --only guest-home
python3 docs/frontend-audit/scripts/collect.py --summary-only
python3 docs/frontend-audit/scripts/collect.py --shots-only --workers 3
```

`seed_audit.py` rewrites `routes.json` with actual object IDs and seed-issued local-only JWTs. All audit passwords are `audit-only-pass`.
