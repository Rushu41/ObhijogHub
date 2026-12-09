"""Print distinct development keys for the local .env file; do not commit output."""

import base64
import secrets

for name in (
    "IDENTITY_KEY_BASE64", "EVIDENCE_KEY_BASE64", "PHONE_HMAC_KEY_BASE64",
    "EXPOSURE_KEY_BASE64", "EXPOSURE_HMAC_KEY_BASE64",
):
    print(f"{name}={base64.b64encode(secrets.token_bytes(32)).decode()}")
