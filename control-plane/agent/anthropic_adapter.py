"""Anthropic Messages API adapter implementing ``LlmAdapter``.

The conversation sent to the model is append-only: assistant turns are replayed
exactly as received (thinking blocks included) and earlier tool results are
never rewritten.

Security notes:
- Reads ``LLM_API_KEY`` and ``LLM_MODEL`` from the environment and never
  hard-codes or logs credentials.
- Never executes tools itself; tool calls are returned as ``LlmToolCall``
  items for ``AgentLoop`` and ``AuditedGatewayCoordinator`` to enforce.
"""

from __future__ import annotations

import math
import os
import re
from collections.abc import Sequence
from typing import Any

import anthropic
from control_plane.agent.llm import (
    LlmAdapterError,
    LlmMessage,
    LlmToolCall,
    LlmTurnResponse,
    LlmUsage,
    ToolDefinition,
)

DEFAULT_MAX_TOKENS = 16_000
DEFAULT_REQUEST_TIMEOUT_S: float = 300.0

# Models for which the API can re-serve a refused request on another model.
_FALLBACK_MODELS = frozenset(
    {
        "claude-fable-5-1",
        "claude-fable-5-2",
        "claude-opus-5",
        "claude-opus-5-5",
        "claude-sonnet-5-5",
    }
)
_FALLBACK_BETA = "server-side-fallback-2026-07-01"
_THINKING_BLOCK_TYPES = frozenset({"thinking", "redacted_thinking"})
_TOOL_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
_DATA_URL_RE = re.compile(r"^data:(image/[a-z+.-]+);base64,(.+)$", re.DOTALL)


def _wire_name(contract_name: str) -> str:
    name = contract_name.replace(".", "__")
    if not _TOOL_NAME_RE.match(name):
        raise LlmAdapterError(
            f"Tool name {contract_name!r} cannot be mapped to a valid tool name."
        )
    return name


def build_tools(tools: Sequence[ToolDefinition]) -> list[dict[str, Any]]:
    """Map tool definitions to Messages API tools."""
    out = []
    for tool in tools:
        schema = dict(tool.parameters) if tool.parameters else {}
        schema.setdefault("type", "object")
        schema.setdefault("properties", {})
        out.append(
            {
                "name": _wire_name(tool.name),
                "description": tool.description or tool.name,
                "input_schema": schema,
            }
        )
    return out


def _tool_result_block(message: LlmMessage) -> dict[str, Any]:
    if not message.tool_call_id:
        raise LlmAdapterError("Tool result message is missing tool_call_id.")
    content: str | list[dict[str, Any]] = message.content
    if message.images:
        content = [{"type": "text", "text": message.content}]
        for url in message.images:
            match = _DATA_URL_RE.match(url)
            if match is None:
                raise LlmAdapterError("Tool image is not a base64 data URL.")
            content.append(
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": match.group(1),
                        "data": match.group(2),
                    },
                }
            )
    return {
        "type": "tool_result",
        "tool_use_id": message.tool_call_id,
        "content": content,
    }


def _assistant_content(message: LlmMessage) -> list[Any]:
    if message.provider_content:
        return list(message.provider_content)
    blocks: list[Any] = []
    if message.content:
        blocks.append({"type": "text", "text": message.content})
    for call in message.tool_calls:
        blocks.append(
            {
                "type": "tool_use",
                "id": call.call_id,
                "name": _wire_name(call.tool),
                "input": call.args,
            }
        )
    return blocks


def build_messages(
    messages: Sequence[LlmMessage],
) -> tuple[list[dict[str, Any]], list[str]]:
    """Return ``(messages, extra_system_text)`` for the Messages API.

    Consecutive tool results and user text are merged into one user turn, with
    the tool results first as the API requires.
    """
    out: list[dict[str, Any]] = []
    system: list[str] = []
    results: list[dict[str, Any]] = []
    texts: list[dict[str, Any]] = []

    def flush() -> None:
        if results or texts:
            out.append({"role": "user", "content": results + texts})
            results.clear()
            texts.clear()

    for message in messages:
        if message.role == "system":
            system.append(message.content)
        elif message.role == "user":
            texts.append({"type": "text", "text": message.content})
        elif message.role == "tool":
            results.append(_tool_result_block(message))
        elif message.role == "assistant":
            content = _assistant_content(message)
            if content:
                flush()
                out.append({"role": "assistant", "content": content})
        else:
            raise LlmAdapterError(f"Unsupported message role: {message.role!r}.")
    flush()
    return out, system


def _block_type(block: Any) -> Any:
    if isinstance(block, dict):
        return block.get("type")
    return getattr(block, "type", None)


def _without_thinking(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cleaned = []
    for message in messages:
        if message["role"] == "assistant":
            content = [
                block
                for block in message["content"]
                if _block_type(block) not in _THINKING_BLOCK_TYPES
            ]
            message = {**message, "content": content}
        cleaned.append(message)
    return cleaned


def _extract_usage(response: Any, model: str) -> LlmUsage | None:
    usage = getattr(response, "usage", None)
    uncached = getattr(usage, "input_tokens", None)
    output = getattr(usage, "output_tokens", None)
    if not isinstance(uncached, int) or not isinstance(output, int):
        return None
    written = getattr(usage, "cache_creation_input_tokens", None) or 0
    read = getattr(usage, "cache_read_input_tokens", None) or 0
    # Expressed in full-price input tokens so one input price covers the budget:
    # cache writes cost 1.25x and cache reads at most 0.1x.
    equivalent = uncached + math.ceil(written * 1.25) + math.ceil(read * 0.1)
    return LlmUsage(
        input_tokens=equivalent,
        output_tokens=output,
        model=str(getattr(response, "model", None) or model),
    )


def _parse_response(
    response: Any, wire_to_contract: dict[str, str], model: str
) -> LlmTurnResponse:
    stop_reason = getattr(response, "stop_reason", None)
    if stop_reason == "refusal":
        raise LlmAdapterError("The model refused this request.")
    if stop_reason in ("max_tokens", "model_context_window_exceeded"):
        raise LlmAdapterError(f"Model response was cut off ({stop_reason}).")

    blocks = getattr(response, "content", None)
    if blocks is None:
        raise LlmAdapterError("Model response is missing content.")

    calls: list[LlmToolCall] = []
    texts: list[str] = []
    for block in blocks:
        kind = getattr(block, "type", None)
        if kind == "text":
            texts.append(block.text)
        elif kind == "tool_use":
            contract = wire_to_contract.get(block.name)
            if contract is None:
                raise LlmAdapterError(
                    f"Model requested unknown or unmapped tool {block.name!r}."
                )
            if not isinstance(block.input, dict):
                raise LlmAdapterError(
                    f"Arguments for tool '{block.name}' must be a JSON object."
                )
            calls.append(
                LlmToolCall(call_id=block.id, tool=contract, args=dict(block.input))
            )

    return LlmTurnResponse(
        tool_calls=tuple(calls),
        assistant_text="".join(texts) or None,
        usage=_extract_usage(response, model),
        provider_content=tuple(blocks),
    )


class AnthropicAdapter:
    """``LlmAdapter`` implementation backed by the Anthropic Messages API."""

    def __init__(
        self,
        *,
        model: str,
        api_key: str | None = None,
        client: Any | None = None,
        effort: str | None = None,
        timeout_s: float = DEFAULT_REQUEST_TIMEOUT_S,
    ) -> None:
        if not isinstance(model, str) or not model.strip():
            raise LlmAdapterError("LLM_MODEL must be a non-empty string.")
        self._model = model.strip()
        self._effort = (effort or "").strip() or None

        if client is None:
            if not isinstance(api_key, str) or not api_key.strip():
                raise LlmAdapterError("LLM_API_KEY is not configured.")
            client = anthropic.Anthropic(api_key=api_key, timeout=timeout_s)
        self._client = client

    @classmethod
    def from_env(cls, *, client: Any | None = None) -> AnthropicAdapter:
        """Construct from ``LLM_API_KEY``, ``LLM_MODEL`` and ``LLM_EFFORT``."""
        api_key = os.environ.get("LLM_API_KEY")
        model = os.environ.get("LLM_MODEL")
        if client is None and (not api_key or not api_key.strip()):
            raise LlmAdapterError("LLM_API_KEY environment variable is not set.")
        if not model or not model.strip():
            raise LlmAdapterError("LLM_MODEL environment variable is not set.")
        return cls(
            model=model,
            api_key=api_key,
            client=client,
            effort=os.environ.get("LLM_EFFORT"),
        )

    def _create(self, kwargs: dict[str, Any]) -> Any:
        if self._model in _FALLBACK_MODELS:
            return self._client.beta.messages.create(
                betas=[_FALLBACK_BETA], fallbacks="default", **kwargs
            )
        return self._client.messages.create(**kwargs)

    def next_turn(
        self,
        *,
        system_prompt: str,
        messages: Sequence[LlmMessage],
        tools: Sequence[ToolDefinition],
    ) -> LlmTurnResponse:
        """Send the conversation and return the next ``LlmTurnResponse``."""
        wire_to_contract: dict[str, str] = {}
        for tool in tools:
            wire = _wire_name(tool.name)
            if wire_to_contract.setdefault(wire, tool.name) != tool.name:
                raise LlmAdapterError(
                    f"Tool name collision mapping '{tool.name}' -> '{wire}'."
                )
        wire_messages, extra_system = build_messages(messages)
        kwargs: dict[str, Any] = {
            "model": self._model,
            "max_tokens": DEFAULT_MAX_TOKENS,
            "system": "\n\n".join([system_prompt, *extra_system]),
            "messages": wire_messages,
            "cache_control": {"type": "ephemeral"},
        }
        if tools:
            kwargs["tools"] = build_tools(tools)
        if self._effort:
            kwargs["output_config"] = {"effort": self._effort}

        try:
            try:
                response = self._create(kwargs)
            except anthropic.BadRequestError as exc:
                if "thinking" not in str(exc):
                    raise
                # A replayed thinking block was rejected; retry once without them.
                kwargs["messages"] = _without_thinking(wire_messages)
                response = self._create(kwargs)
        except anthropic.APITimeoutError as exc:
            raise LlmAdapterError("Anthropic API request timed out.") from exc
        except anthropic.AuthenticationError as exc:
            raise LlmAdapterError(
                "Anthropic authentication failed; verify LLM_API_KEY."
            ) from exc
        except anthropic.AnthropicError as exc:
            raise LlmAdapterError(
                f"Anthropic SDK error ({type(exc).__name__}): {exc}"
            ) from exc

        return _parse_response(response, wire_to_contract, self._model)
