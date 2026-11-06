from typing import Annotated

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Case, CitizenUser, StaffUser
from app.schemas import CaseCredentials
from app.services.cases import authenticate_case
from app.services.citizens import session_user as citizen_session_user
from app.services.staff import session_user

DB = Annotated[Session, Depends(get_db)]


def require_case(db: Session, credentials: CaseCredentials) -> Case:
    case = authenticate_case(db, credentials.complaint_id, credentials.passphrase)
    if case is None:
        raise HTTPException(401, "Invalid case credentials")
    return case


def require_staff(db: DB, authorization: Annotated[str | None, Header()] = None) -> StaffUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Staff session required")
    user = session_user(db, authorization[7:])
    if user is None:
        raise HTTPException(401, "Staff session expired")
    return user


def require_citizen(db: DB, authorization: Annotated[str | None, Header()] = None) -> CitizenUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Citizen session required")
    user = citizen_session_user(db, authorization[7:])
    if user is None:
        raise HTTPException(401, "Citizen session expired or account suspended")
    return user


def require_role(*roles: str):
    def dependency(user: Annotated[StaffUser, Depends(require_staff)]) -> StaffUser:
        if user.role not in roles:
            raise HTTPException(403, "Role not permitted")
        return user

    return dependency
