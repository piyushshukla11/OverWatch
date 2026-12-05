"""Teardown must succeed when the egress proxy was recreated after the session."""

import docker
import pytest
from control_plane.sessions.container_manager import SessionContainerManager

PROXY = "ow-recreated-proxy-test"
SESSION = "s_01ABCDEFGHJKMNPQRSTVWXYZ77"


def _client():
    try:
        client = docker.from_env()
        client.ping()
        client.images.get("ubuntu/squid:5.2-22.04_beta")
    except Exception as exc:
        pytest.skip(f"Docker or squid image unavailable: {exc}")
    return client


def test_teardown_with_proxy_that_never_joined_the_session_network():
    client = _client()
    proxy = client.containers.create("ubuntu/squid:5.2-22.04_beta", name=PROXY)
    network = client.networks.create(f"sess_net_{SESSION}", internal=True)
    try:
        SessionContainerManager(
            proxy_container_name=PROXY, docker_client=client
        ).teardown_session(SESSION)

        assert not client.networks.list(names=[network.name])
    finally:
        proxy.remove(force=True)
        for leftover in client.networks.list(names=[network.name]):
            leftover.remove()
