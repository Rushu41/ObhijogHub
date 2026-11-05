from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class CaseCredentials(BaseModel):
    complaint_id: str = Field(min_length=5, max_length=32)
    passphrase: str = Field(min_length=11, max_length=200)


class CaseCreate(BaseModel):
    title: str = Field(min_length=4, max_length=180)
    description: str = Field(min_length=20, max_length=5000)
    targeted_person: bool
    safety_signals: list[
        Literal[
            "threat_to_life",
            "sextortion",
            "intimate_image",
            "sexual_deepfake",
            "under_18",
            "self_harm",
            "repeated_harassment",
            "doxxing",
            "account_hacking",
        ]
    ] = Field(default_factory=list, max_length=9)


class CaseCreated(BaseModel):
    complaint_id: str
    passphrase: str
    warning: str


class EventOut(BaseModel):
    status: str
    at: datetime
    reason: str


class CaseOut(BaseModel):
    complaint_id: str
    title: str
    description: str
    status: str
    severity: str
    privacy_level: int
    created_at: datetime
    assigned_officer_id: str | None = None
    events: list[EventOut]


class StaffLogin(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=12, max_length=200)
    totp_code: str = Field(pattern=r"^[0-9]{6}$")


class StaffCreate(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=12, max_length=200)
    role: Literal["reviewer", "officer", "supervisor", "administrator"]
    unit_id: str | None = None


class OTPStart(CaseCredentials):
    phone: str = Field(min_length=11, max_length=20)


class OTPVerify(CaseCredentials):
    challenge_id: str
    code: str = Field(pattern=r"^[0-9]{6}$")


class IdentityUpgrade(CaseCredentials):
    challenge_id: str
    level: Literal[2, 3]
    name: str | None = Field(default=None, max_length=200)
    representative: str | None = Field(default=None, max_length=500)


class ConsentGrant(CaseCredentials):
    recipient_staff_id: str
    purpose: str = Field(min_length=10, max_length=200)
    fields: Literal["phone", "name", "phone,name"]


class ConsentRevoke(CaseCredentials):
    consent_id: str
