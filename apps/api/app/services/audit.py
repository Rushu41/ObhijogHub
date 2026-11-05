import hashlib
import json

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import AuditLog


def append_audit(db: Session, action: str, entity_id: str, actor_id: str | None = None) -> AuditLog:
    # Serialize hash-chain appends in PostgreSQL transactions.
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(1938472)"))
    previous = db.scalar(select(AuditLog).order_by(AuditLog.id.desc()).limit(1))
    prev_hash = previous.entry_hash if previous else "0" * 64
    payload = json.dumps(
        {"action": action, "entity_id": entity_id, "actor_id": actor_id}, sort_keys=True
    )
    entry_hash = hashlib.sha256((prev_hash + payload).encode()).hexdigest()
    row = AuditLog(
        action=action,
        actor_id=actor_id,
        entity_id=entity_id,
        previous_hash=prev_hash,
        entry_hash=entry_hash,
    )
    db.add(row)
    db.flush()
    return row


def verify_chain(db: Session) -> bool:
    previous = "0" * 64
    for row in db.scalars(select(AuditLog).order_by(AuditLog.id)):
        payload = json.dumps(
            {"action": row.action, "entity_id": row.entity_id, "actor_id": row.actor_id},
            sort_keys=True,
        )
        expected = hashlib.sha256((previous + payload).encode()).hexdigest()
        if row.previous_hash != previous or row.entry_hash != expected:
            return False
        previous = row.entry_hash
    return True
