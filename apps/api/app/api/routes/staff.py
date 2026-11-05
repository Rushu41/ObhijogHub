from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DB, require_role, require_staff
from app.models import StaffUnit, StaffUser
from app.schemas import StaffCreate, StaffLogin
from app.services.staff import create_staff, login, logout

router = APIRouter(prefix="/staff", tags=["staff"])


@router.post("/login")
def staff_login(payload: StaffLogin, db: DB):
    result = login(db, payload.email, payload.password, payload.totp_code)
    if not result:
        raise HTTPException(401, "Invalid credentials or authentication code")
    raw, user = result
    return {"token": raw, "role": user.role, "expires_in_seconds": 3600}


@router.post("/logout")
def staff_logout(
    db: DB,
    user: Annotated[StaffUser, Depends(require_staff)],
    authorization: Annotated[str, Header()],
):
    logout(db, authorization[7:])
    return {"ok": True}


@router.get("/me")
def staff_me(user: Annotated[StaffUser, Depends(require_staff)]):
    return {"id": user.id, "email": user.email, "role": user.role}


@router.post("/users", status_code=201)
def staff_create(
    payload: StaffCreate,
    db: DB,
    admin: Annotated[StaffUser, Depends(require_role("administrator"))],
):
    if payload.role in ("officer", "supervisor") and (
        not payload.unit_id or db.get(StaffUnit, payload.unit_id) is None
    ):
        raise HTTPException(400, "Officer and supervisor require a configured unit")
    try:
        user, secret = create_staff(
            db, payload.email, payload.password, payload.role, admin.id, payload.unit_id
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Staff email already exists")
    # Secret is shown once to the admin for secure handoff; never retrieve it again.
    return {"id": user.id, "email": user.email, "role": user.role, "totp_setup_secret_once": secret}


@router.get("/users")
def staff_list(
    db: DB,
    admin: Annotated[StaffUser, Depends(require_role("administrator"))],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    rows = db.scalars(
        select(StaffUser).order_by(StaffUser.created_at.desc()).limit(limit).offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": row.id,
                "email": row.email,
                "role": row.role,
                "unit_id": row.unit_id,
                "active": row.active,
            }
            for row in rows
        ]
    }
