"""End sessions that have outlived their profile's ``ttl_minutes``."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import datetime, timedelta

from control_plane.api.sessions import (
    _parse_created_at_utc,
    _persist_session_state,
    _publish_session_state,
    end_session_route,
)
from control_plane.audit.audit_writer import format_utc_iso
from control_plane.db.models import SessionModel
from control_plane.events.event_bus import EventBus
from control_plane.sessions.container_manager import SessionContainerManager
from control_plane.sessions.profile_loader import ProfileLoader
from control_plane.sessions.session_runner import SessionRunner
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

logger = logging.getLogger(__name__)

TIME_LIMIT_REASON = "time limit reached"
SWEEP_INTERVAL_S = 30.0
# Starting and already-finished sessions are left alone; ENDING is retried.
_LIMITED_STATES = ("AWAITING_PLAN_APPROVAL", "ACTIVE", "PAUSED", "ENDING")


def end_expired_sessions(
    *,
    session_factory: sessionmaker[Session],
    container_manager: SessionContainerManager,
    event_bus: EventBus,
    session_runner: SessionRunner,
    profile_loader: ProfileLoader,
    clock: Callable[[], datetime],
) -> list[str]:
    """Tear down every session past its time limit; return the IDs ended."""
    with session_factory() as db:
        rows = db.execute(
            select(
                SessionModel.session_id,
                SessionModel.owner_id,
                SessionModel.profile,
                SessionModel.state,
                SessionModel.created_at,
            ).where(SessionModel.state.in_(_LIMITED_STATES))
        ).all()

    ended: list[str] = []
    for session_id, owner_id, profile_name, state, created_at in rows:
        try:
            ttl = profile_loader.load(profile_name).resources.ttl_minutes
            now = clock()
            if now < _parse_created_at_utc(created_at) + timedelta(minutes=ttl):
                continue
            if state != "ENDING":
                now_iso = format_utc_iso(now)
                _persist_session_state(
                    session_factory,
                    session_id=session_id,
                    owner_id=owner_id,
                    new_state="ENDING",
                    now_iso=now_iso,
                )
                _publish_session_state(
                    event_bus,
                    session_id=session_id,
                    state="ENDING",
                    ts=now_iso,
                    reason=TIME_LIMIT_REASON,
                )
            end_session_route(
                session_id=session_id,
                owner_id=owner_id,
                session_factory=session_factory,
                container_manager=container_manager,
                event_bus=event_bus,
                session_runner=session_runner,
                clock=clock,
            )
            ended.append(session_id)
        except Exception:
            logger.exception("Could not end expired session %s", session_id)
    return ended
