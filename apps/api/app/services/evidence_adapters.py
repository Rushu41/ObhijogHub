"""Pluggable malware-scan and trusted-timestamp adapters for evidence sealing.

Both adapters are disabled: no scanner or RFC 3161 timestamp authority is configured in
this prototype. They exist so a reviewed provider can be wired in later without changing
the sealing flow. Their status strings are returned to clients so the UI never presents a
missing integration as a working one.
"""

from dataclasses import dataclass
from typing import Literal

ScanVerdict = Literal["clean", "infected", "not_configured"]


@dataclass(frozen=True)
class ScanResult:
    verdict: ScanVerdict
    provider: str | None
    detail: str


@dataclass(frozen=True)
class TimestampResult:
    reference: str | None
    provider: str | None
    status: str


MALWARE_SCAN_NOT_CONFIGURED = "not scanned; no malware scanner is configured"
TIMESTAMP_LOCAL_ONLY = "local timestamp only; RFC 3161 unavailable"


def scan_for_malware(content: bytes, media_type: str) -> ScanResult:
    """Return the scan verdict. Disabled until a real scanner is reviewed and configured."""
    return ScanResult(verdict="not_configured", provider=None, detail=MALWARE_SCAN_NOT_CONFIGURED)


def request_trusted_timestamp(sha256_hex: str) -> TimestampResult:
    """Request an RFC 3161 token for a digest. Disabled: only the local seal time exists."""
    return TimestampResult(reference=None, provider=None, status=TIMESTAMP_LOCAL_ONLY)
