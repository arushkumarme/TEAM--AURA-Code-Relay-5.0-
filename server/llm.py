"""Groq (OpenAI-compatible) client with JSON output, one repair attempt, a model fallback, and cost tracking.

Swap to local Ollama/vLLM by changing GROQ_BASE_URL and model names in .env: same API.
"""
from __future__ import annotations

import json
import time
from contextvars import ContextVar

import httpx

from .config import GROQ_API_KEY, GROQ_BASE_URL, MODEL_FAST, MODEL_REASONING
from .core import bus

# Notional reference prices (USD per 1M tokens) so the dashboard can show cost per ticket.
PRICES = {MODEL_REASONING: (0.15, 0.60), MODEL_FAST: (0.05, 0.08)}


# Set for background runs (priming the morning queue) so they never spend the Groq quota.
OFFLINE: ContextVar[bool] = ContextVar("aura_llm_offline", default=False)


def available() -> bool:
    return bool(GROQ_API_KEY) and not OFFLINE.get()


async def _chat(model: str, system: str, user: str, temperature: float) -> tuple[str, dict]:
    async with httpx.AsyncClient(timeout=45) as client:
        r = await client.post(
            f"{GROQ_BASE_URL}/chat/completions",
            headers={"Authorization": f"Bearer {GROQ_API_KEY}"},
            json={"model": model, "temperature": temperature, "response_format": {"type": "json_object"},
                  "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]},
        )
        r.raise_for_status()
        d = r.json()
        return d["choices"][0]["message"]["content"], d.get("usage", {})


async def json_call(case_id: str, agent: str, purpose: str, system: str, user: str, *, fast: bool = False,
                    validate=None, temperature: float = 0.0) -> dict | None:
    """Returns parsed JSON or None (caller then uses its deterministic fallback)."""
    from .tools import ctx

    if not available():
        return None
    models = [MODEL_FAST, MODEL_REASONING] if fast else [MODEL_REASONING, MODEL_FAST]
    c = ctx(case_id)
    last_err = ""
    for mi, model in enumerate(models):
        prompt = user
        for attempt in range(2):
            t0 = time.time()
            try:
                text, usage = await _chat(model, system, prompt, temperature)
                c["model_calls"] += 1
                tin, tout = usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)
                c["tokens_in"] += tin
                c["tokens_out"] += tout
                pin, pout = PRICES.get(model, (0.15, 0.6))
                c["cost_usd"] += tin / 1e6 * pin + tout / 1e6 * pout
                data = json.loads(text)
                if validate:
                    err = validate(data)
                    if err:
                        raise ValueError(err)
                bus.emit(case_id, "model", f"{purpose}", agent=agent, status="ok",
                         detail=f"{model} · {tin}+{tout} tokens · {time.time() - t0:.1f}s",
                         data={"model": model, "tokens_in": tin, "tokens_out": tout})
                return data
            except Exception as e:  # noqa: BLE001
                last_err = str(e)[:160]
                if attempt == 0:
                    bus.emit(case_id, "model_retry", f"{purpose}: output rejected, repairing", agent=agent,
                             status="warn", detail=last_err, audit_type="retried")
                    prompt = user + f"\n\nYour previous answer was invalid: {last_err}. Return only valid JSON in the required shape."
        if mi == 0:
            bus.emit(case_id, "model_retry", f"{purpose}: switching to fallback model {models[1]}", agent=agent,
                     status="warn", detail=last_err, audit_type="fallback_used")
    return None
