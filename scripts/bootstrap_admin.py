"""One-time local administrator bootstrap. Requires environment password and keys."""

import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps" / "api"))
from app.db.session import SessionLocal
from app.models import StaffUser
from app.services.staff import create_staff
from sqlalchemy import select

parser = argparse.ArgumentParser()
parser.add_argument("--email", required=True)
args = parser.parse_args()
password = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD", "")
if len(password) < 16:
    raise SystemExit(
        "Set a 16+ character BOOTSTRAP_ADMIN_PASSWORD environment variable"
    )
with SessionLocal() as db:
    if db.scalar(select(StaffUser).limit(1)):
        raise SystemExit(
            "Staff already exists; ask an administrator to create another account"
        )
    user, secret = create_staff(db, args.email, password, "administrator")
    print("Administrator created:", user.email)
    print("TOTP setup secret (shown once):", secret)
    print("Store it in an authenticator app, then clear BOOTSTRAP_ADMIN_PASSWORD.")
