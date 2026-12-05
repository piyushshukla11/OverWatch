"""Files added by the user land as plain, sandbox-owned workspace files."""

import io
import tarfile
from unittest.mock import MagicMock

import pytest
from control_plane.sessions.container_manager import (
    InvalidUploadNameError,
    SessionContainerManager,
    validate_upload_name,
)

SESSION = "s_01ABCDEFGHJKMNPQRSTVWXYZ01"


def test_file_is_archived_for_the_sandbox_user():
    client = MagicMock()
    container = client.containers.get.return_value
    container.put_archive.return_value = True

    SessionContainerManager(docker_client=client).put_workspace_file(
        SESSION, "my notes.txt", b"hello"
    )

    path, raw = container.put_archive.call_args.args
    assert path == "/workspace"
    with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
        (member,) = archive.getmembers()
        assert (member.name, member.uid, member.isreg()) == ("my notes.txt", 1000, True)
        assert archive.extractfile(member).read() == b"hello"


@pytest.mark.parametrize(
    "name", ["", ".", "..", "../x", "a/b", "/etc/passwd", "a\\b", "a\nb", "x" * 201]
)
def test_names_that_are_not_plain_file_names_are_rejected(name):
    with pytest.raises(InvalidUploadNameError):
        validate_upload_name(name)
