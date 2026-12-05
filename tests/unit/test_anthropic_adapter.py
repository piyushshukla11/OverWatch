"""Anthropic adapter request mapping, response parsing and provider selection."""

from types import SimpleNamespace
from unittest.mock import MagicMock

import anthropic
import pytest
from control_plane.agent.anthropic_adapter import AnthropicAdapter, build_messages
from control_plane.agent.llm import (
    LlmAdapterError,
    LlmMessage,
    LlmToolCall,
    ToolDefinition,
)
from control_plane.agent.provider import llm_adapter_from_env

TOOLS = (ToolDefinition(name="files.read", description="Read", parameters={}),)


def _response(content, stop_reason="tool_use", **usage):
    fields = {"input_tokens": 10, "output_tokens": 5, **usage}
    return SimpleNamespace(
        content=content,
        stop_reason=stop_reason,
        model="claude-test",
        usage=SimpleNamespace(**fields),
    )


def _tool_use(name="files__read"):
    return SimpleNamespace(type="tool_use", id="tu_1", name=name, input={"path": "a"})


def test_tool_results_and_follow_up_text_share_one_user_turn():
    call = LlmToolCall(call_id="a", tool="files.read", args={})
    messages, system = build_messages(
        [
            LlmMessage(role="user", content="go"),
            LlmMessage(role="assistant", tool_calls=(call,)),
            LlmMessage(role="user", content="also this"),
            LlmMessage(
                role="tool",
                content="{}",
                tool_call_id="a",
                images=("data:image/png;base64,AAAA",),
            ),
        ]
    )

    assert system == []
    assert [m["role"] for m in messages] == ["user", "assistant", "user"]
    result, text = messages[2]["content"]
    assert result["type"] == "tool_result"
    assert result["content"][1]["source"]["media_type"] == "image/png"
    assert text == {"type": "text", "text": "also this"}


def test_provider_content_is_replayed_unchanged():
    blocks = ({"type": "thinking", "thinking": "", "signature": "s"},)
    messages, _ = build_messages(
        [LlmMessage(role="assistant", content="x", provider_content=blocks)]
    )

    assert messages[0]["content"] == list(blocks)


def test_next_turn_maps_tool_calls_and_counts_cached_tokens():
    client = MagicMock()
    client.messages.create.return_value = _response(
        [_tool_use()], cache_creation_input_tokens=100, cache_read_input_tokens=1000
    )
    adapter = AnthropicAdapter(model="claude-test", client=client)

    turn = adapter.next_turn(
        system_prompt="sys",
        messages=[LlmMessage(role="user", content="go")],
        tools=TOOLS,
    )

    assert turn.tool_calls == (
        LlmToolCall(call_id="tu_1", tool="files.read", args={"path": "a"}),
    )
    assert turn.usage.input_tokens == 10 + 125 + 100
    sent = client.messages.create.call_args.kwargs
    assert sent["tools"][0]["name"] == "files__read"
    assert "output_config" not in sent


def test_supported_models_opt_into_refusal_fallback():
    client = MagicMock()
    client.beta.messages.create.return_value = _response([], stop_reason="end_turn")
    adapter = AnthropicAdapter(model="claude-opus-5-5", client=client, effort="high")

    adapter.next_turn(system_prompt="s", messages=[], tools=())

    sent = client.beta.messages.create.call_args.kwargs
    assert sent["fallbacks"] == "default"
    assert sent["output_config"] == {"effort": "high"}


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
def test_unusable_stop_reasons_never_run_tools(stop_reason):
    client = MagicMock()
    client.messages.create.return_value = _response([_tool_use()], stop_reason)
    adapter = AnthropicAdapter(model="claude-test", client=client)

    with pytest.raises(LlmAdapterError):
        adapter.next_turn(system_prompt="s", messages=[], tools=TOOLS)


def test_rejected_thinking_blocks_are_stripped_and_retried_once():
    error = anthropic.BadRequestError(
        "Invalid signature in thinking block",
        response=MagicMock(status_code=400),
        body=None,
    )
    client = MagicMock()
    client.messages.create.side_effect = [error, _response([], "end_turn")]
    adapter = AnthropicAdapter(model="claude-test", client=client)
    blocks = ({"type": "thinking"}, {"type": "text", "text": "x"})

    adapter.next_turn(
        system_prompt="s",
        messages=[
            LlmMessage(role="user", content="go"),
            LlmMessage(role="assistant", provider_content=blocks),
        ],
        tools=(),
    )

    retried = client.messages.create.call_args.kwargs["messages"]
    assert retried[1]["content"] == [{"type": "text", "text": "x"}]


@pytest.mark.parametrize(
    ("env", "expected"),
    [
        ({"LLM_MODEL": "claude-opus-5-5"}, "AnthropicAdapter"),
        ({"LLM_MODEL": "gpt-test"}, "OpenAIResponsesAdapter"),
        ({"LLM_MODEL": "local", "LLM_PROVIDER": "openai"}, "OpenAIResponsesAdapter"),
    ],
)
def test_provider_selection(monkeypatch, env, expected):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    monkeypatch.setenv("LLM_API_KEY", "k")
    for key, value in env.items():
        monkeypatch.setenv(key, value)

    assert type(llm_adapter_from_env()).__name__ == expected


def test_unknown_provider_is_rejected(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "nope")

    with pytest.raises(LlmAdapterError):
        llm_adapter_from_env()
