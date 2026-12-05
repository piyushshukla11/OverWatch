"""Unfinished sessions are torn down after a control plane restart."""

from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from control_plane.db.models import ApprovalModel, SessionModel
from control_plane.db.session import create_db_engine, create_session_factory, init_db
from control_plane.events.event_bus import EventBus
from control_plane.gateway.approval_manager import ApprovalManager
from control_plane.sessions.recovery import recover_interrupted_sessions

NOW = "2026-01-01T00:00:00.000000Z"
ACTIVE = "s_01ABCDEFGHJKMNPQRSTVWXYZ01"
ENDING = "s_01ABCDEFGHJKMNPQRSTVWXYZ02"
ENDED = "s_01ABCDEFGHJKMNPQRSTVWXYZ03"
APPROVAL = "a_01ABCDEFGHJKMNPQRSTVWXYZ04"


@pytest.fixture()
def env(tmp_path: Path):
    engine = create_db_engine(f"sqlite:///{tmp_path / 'r.db'}")
    init_db(engine)
    factory = create_session_factory(engine)
    with factory() as db:
        for sid, state in ((ACTIVE, "ACTIVE"), (ENDING, "ENDING"), (ENDED, "ENDED")):
            db.add(
                SessionModel(
                    session_id=sid,
                    state=state,
                    profile="coding",
                    owner_id="owner",
                    dry_run=0,
                    created_at=NOW,
                    updated_at=NOW,
                )
            )
        db.commit()
        db.add(
            ApprovalModel(
                approval_id=APPROVAL,
                session_id=ACTIVE,
                call_id="c1",
                tool="terminal.run",
                tier="sensitive",
                args_redacted="{}",
                reason="ask",
                irreversible=1,
                expires_at="2099-01-01T00:00:00.000000Z",
                status="pending",
            )
        )
        db.commit()
    bus = EventBus(factory)
    return factory, bus, ApprovalManager(session_factory=factory, event_bus=bus)


def _recover(env, containers):
    factory, bus, approvals = env
    return recover_interrupted_sessions(
        session_factory=factory,
        container_manager=containers,
        event_bus=bus,
        approval_manager=approvals,
        clock=lambda: datetime(2026, 1, 2, tzinfo=UTC),
    )


def _state(factory, sid):
    with factory() as db:
        return db.get(SessionModel, sid).state


def test_unfinished_sessions_are_torn_down_and_closed(env):
    containers = MagicMock()

    closed = _recover(env, containers)

    factory = env[0]
    assert sorted(closed) == [ACTIVE, ENDING]
    assert containers.teardown_session.call_count == 2
    assert _state(factory, ACTIVE) == "FAILED"
    assert _state(factory, ENDING) == "ENDED"
    assert _state(factory, ENDED) == "ENDED"
    with factory() as db:
        assert db.get(ApprovalModel, APPROVAL).status == "timed_out"
    assert _recover(env, containers) == []


def test_ending_session_is_not_marked_ended_when_teardown_fails(env):
    containers = MagicMock()
    containers.teardown_session.side_effect = RuntimeError("docker down")

    _recover(env, containers)

    assert _state(env[0], ENDING) == "FAILED"
