"""Close sessions left behind by a previous control plane process.

Agent conversations, MCP runtimes and approval continuations live only in
memory, so after a restart no unfinished session can make progress. Each one is
torn down and given a final state instead of appearing alive.
"""

from __future__ import annotations

import contextlib
import logging
from collections.abc import Callable
from datetime import UTC, datetime

from control_plane.audit.audit_writer import format_utc_iso
from control_plane.db.models import SessionModel
from control_plane.events.event_bus import EventBus
from control_plane.gateway.approval_manager import ApprovalManager
from control_plane.sessions.container_manager import SessionContainerManager
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

logger = logging.getLogger(__name__)

RESTART_REASON = "control plane restarted"
_FINISHED_STATES = ("ENDED", "FAILED")


def recover_interrupted_sessions(
    *,
    session_factory: sessionmaker[Session],
    container_manager: SessionContainerManager,
    event_bus: EventBus,
    approval_manager: ApprovalManager,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> list[str]:
    """Tear down unfinished sessions; return the IDs that were closed."""
    with session_factory() as db:
        rows = db.execute(
            select(SessionModel.session_id, SessionModel.state).where(
                SessionModel.state.not_in(_FINISHED_STATES)
            )
        ).all()

    closed: list[str] = []
    for session_id, state in rows:
        try:
            approval_manager.cancel_pending(session_id=session_id)
        except Exception:
            logger.warning("Could not cancel approvals for %s", session_id)

        torn_down = True
        try:
            container_manager.teardown_session(session_id)
        except Exception:
            torn_down = False
            logger.warning(
                "Could not remove sandbox resources for %s; end the session "
                "again once Docker is reachable.",
                session_id,
            )

        # A session that was already ending is only ENDED once teardown worked.
        final_state = "ENDED" if state == "ENDING" and torn_down else "FAILED"
        now_iso = format_utc_iso(clock())
        with session_factory() as db:
            row = db.get(SessionModel, session_id)
            if row is None:
                continue
            row.state = final_state
            row.updated_at = now_iso
            db.commit()
        with contextlib.suppress(Exception):
            event_bus.publish(
                session_id=session_id,
                event_type="session_state",
                data={"state": final_state, "reason": RESTART_REASON},
                ts=now_iso,
            )
        closed.append(session_id)
    return closed
