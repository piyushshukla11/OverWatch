"""Sessions are torn down once they pass their profile's time limit."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from control_plane.api.reaper import TIME_LIMIT_REASON, end_expired_sessions
from control_plane.db.models import SessionModel
from control_plane.db.session import create_db_engine, create_session_factory, init_db
from control_plane.events.event_bus import EventBus

NOW = datetime(2026, 12, 5, 12, 0, tzinfo=UTC)


@pytest.fixture
def factory(tmp_path):
    engine = create_db_engine(f"sqlite:///{tmp_path / 'ttl.db'}")
    init_db(engine)
    yield create_session_factory(engine)
    engine.dispose()


def _add(factory, session_id, age_minutes, state):
    stamp = (NOW - timedelta(minutes=age_minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")
    with factory() as db:
        db.add(
            SessionModel(
                session_id=session_id,
                owner_id="owner",
                profile="coding",
                state=state,
                dry_run=False,
                created_at=stamp,
                updated_at=stamp,
            )
        )
        db.commit()


def test_only_unfinished_sessions_past_the_limit_are_ended(factory):
    old = "s_01ABCDEFGHJKMNPQRSTVWXYZ01"
    young = "s_01ABCDEFGHJKMNPQRSTVWXYZ02"
    finished = "s_01ABCDEFGHJKMNPQRSTVWXYZ03"
    _add(factory, old, 61, "PAUSED")
    _add(factory, young, 59, "ACTIVE")
    _add(factory, finished, 600, "ENDED")
    containers = MagicMock()
    runner = MagicMock()
    profiles = MagicMock()
    profiles.load.return_value = SimpleNamespace(
        resources=SimpleNamespace(ttl_minutes=60)
    )
    bus = EventBus(factory)

    ended = end_expired_sessions(
        session_factory=factory,
        container_manager=containers,
        event_bus=bus,
        session_runner=runner,
        profile_loader=profiles,
        clock=lambda: NOW,
    )

    assert ended == [old]
    containers.teardown_session.assert_called_once_with(old)
    runner.close_runtime.assert_called_once_with(old)
    with factory() as db:
        assert db.get(SessionModel, old).state == "ENDED"
        assert db.get(SessionModel, young).state == "ACTIVE"
    reasons = [e.data.get("reason") for e in bus.replay(session_id=old)]
    assert TIME_LIMIT_REASON in reasons
