"""Select the model provider adapter from the environment."""

from __future__ import annotations

import os

from control_plane.agent.anthropic_adapter import AnthropicAdapter
from control_plane.agent.llm import LlmAdapter, LlmAdapterError
from control_plane.agent.openai_adapter import OpenAIResponsesAdapter


def llm_adapter_from_env() -> LlmAdapter:
    """Build the adapter named by ``LLM_PROVIDER``.

    Without it, ``claude-*`` models use Anthropic and everything else uses the
    OpenAI Responses API (``OPENAI_BASE_URL`` selects a compatible server).
    """
    provider = os.environ.get("LLM_PROVIDER", "").strip().lower()
    if not provider:
        model = os.environ.get("LLM_MODEL", "").strip()
        provider = "anthropic" if model.startswith("claude-") else "openai"
    if provider == "anthropic":
        return AnthropicAdapter.from_env()
    if provider == "openai":
        return OpenAIResponsesAdapter.from_env()
    raise LlmAdapterError(
        f"Unknown LLM_PROVIDER {provider!r}; use openai or anthropic."
    )
