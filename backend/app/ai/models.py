"""Model registry: which provider models DevTrace may use, their limits and their availability.

Built-in entries were checked against each provider's official model documentation on the
`verified` date. Operators add or override entries with AI_MODEL_REGISTRY_FILE (JSON) and
restrict them with AI_MODELS, without code changes. Nothing here ever substitutes one model
or provider for another: callers either get the exact model asked for, or a refusal.
"""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass, replace
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.core.config import AI_CREDENTIALS, AI_PROVIDER_NAMES, Settings

PROVIDER_LABELS = {"openai": "OpenAI", "gemini": "Google Gemini", "groq": "Groq", "ollama": "Ollama"}
PROVIDER_KINDS = {"openai": "hosted", "gemini": "hosted", "groq": "hosted", "ollama": "local"}
# The preferred default when Gemini is usable and no default is configured.
PREFERRED_DEFAULT = ("gemini", "gemini-3.8-flash")
# Model IDs become part of a request path (Gemini) or body; keep them to a conservative alphabet.
MODEL_ID = {"gemini": r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}"}
DEFAULT_MODEL_ID = r"[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}"

Reasoning = Literal["none", "thinking_level", "thinking_budget", "reasoning_effort"]


@dataclass(frozen=True)
class ModelSpec:
    provider: str
    id: str
    label: str
    family: str
    status: Literal["stable", "preview", "deprecated"]
    context_window: int
    max_output_tokens: int
    structured_output: Literal["json_schema", "json_object"]
    reasoning: Reasoning = "none"
    # Sent as thinkingLevel / thinkingBudget / reasoning_effort; chosen to leave output budget.
    reasoning_value: str | int | None = None
    shutdown: str | None = None  # ISO date announced by the provider
    note: str = ""
    source: str = ""
    verified: str = ""
    # False: listed for visibility, usable only when an operator enables it explicitly.
    enabled: bool = True

    @property
    def key(self) -> str:
        return f"{self.provider}:{self.id}"

    def retired(self, today: date | None = None) -> bool:
        return bool(self.shutdown) and date.fromisoformat(self.shutdown) <= (today or date.today())


GEMINI_DOCS = "https://aistudio.google.com/docs/models"
GROQ_DOCS = "https://console.groq.com/docs/models"
VERIFIED = "2026-12-01"

BUILTIN: tuple[ModelSpec, ...] = (
    ModelSpec("gemini", "gemini-3.8-flash", "Gemini 3.8 Flash", "Flash", "stable", 1_048_576, 65_536,
              "json_schema", "thinking_level", "low",
              note="Thinking cannot be fully disabled; 'minimal' is not supported on this model.",
              source=GEMINI_DOCS, verified=VERIFIED),
    ModelSpec("gemini", "gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite", "Flash-Lite", "stable", 1_048_576,
              65_536, "json_schema", "thinking_level", "minimal", source=GEMINI_DOCS, verified=VERIFIED),
    ModelSpec("gemini", "gemini-3.1-pro-preview", "Gemini 3.1 Pro (preview)", "Pro", "preview", 1_048_576,
              65_536, "json_schema", "thinking_level", "low",
              note="No stable Pro model is listed; preview models can change without notice.",
              source=GEMINI_DOCS, verified=VERIFIED),
    ModelSpec("groq", "openai/gpt-oss-120b", "GPT-OSS 120B", "GPT-OSS", "stable", 131_072, 65_536,
              "json_schema", "reasoning_effort", "low", source=GROQ_DOCS, verified=VERIFIED),
    ModelSpec("groq", "openai/gpt-oss-20b", "GPT-OSS 20B", "GPT-OSS", "stable", 131_072, 65_536,
              "json_schema", "reasoning_effort", "low", source=GROQ_DOCS, verified=VERIFIED),
    ModelSpec("groq", "llama-3.3-70b-versatile", "Llama 3.3 70B", "Llama", "deprecated", 131_072, 32_768,
              "json_object", shutdown="2026-08-16",
              note="Shut down for free and developer tiers; enterprise committed-spend contracts are "
                   "not affected. Groq recommends openai/gpt-oss-120b.",
              source="https://console.groq.com/docs/deprecations", verified=VERIFIED),
    ModelSpec("openai", "gpt-4o-mini", "GPT-4o mini", "GPT-4o", "deprecated", 128_000, 16_384,
              "json_schema", shutdown="2027-01-14",
              note="Deprecated by OpenAI; shutdown announced for 2027-01-14.",
              source="https://developers.openai.com/api/docs/deprecations", verified=VERIFIED),
)


class _Entry(BaseModel):
    """One registry-file entry. Only provider and id are required when overriding a built-in."""
    model_config = ConfigDict(extra="forbid")
    provider: Literal["openai", "gemini", "groq", "ollama"]
    id: str = Field(min_length=1, max_length=120)
    label: str | None = Field(default=None, max_length=80)
    family: str | None = Field(default=None, max_length=40)
    status: Literal["stable", "preview", "deprecated"] | None = None
    context_window: int | None = Field(default=None, ge=1024, le=10_000_000)
    max_output_tokens: int | None = Field(default=None, ge=32, le=1_000_000)
    structured_output: Literal["json_schema", "json_object"] | None = None
    reasoning: Reasoning | None = None
    reasoning_value: str | int | None = None
    shutdown: date | None = None
    note: str | None = Field(default=None, max_length=400)
    source: str | None = Field(default=None, max_length=300, pattern=r"^https://")
    verified: date | None = None
    enabled: bool | None = None


class _File(BaseModel):
    model_config = ConfigDict(extra="forbid")
    models: list[_Entry] = Field(max_length=200)


class RegistryError(ValueError):
    pass


def valid_id(provider: str, model: str) -> bool:
    return bool(re.fullmatch(MODEL_ID.get(provider, DEFAULT_MODEL_ID), model)) and ".." not in model


@lru_cache(maxsize=8)
def _load(path: str, mtime: float) -> tuple[_Entry, ...]:
    try:
        data = _File.model_validate_json(Path(path).read_bytes())
    except (OSError, ValidationError, ValueError) as exc:
        # Field locations only: never echo file contents.
        raise RegistryError(f"AI_MODEL_REGISTRY_FILE is invalid ({type(exc).__name__}).") from None
    for entry in data.models:
        if not valid_id(entry.provider, entry.id):
            raise RegistryError(f"AI_MODEL_REGISTRY_FILE has an invalid model id for {entry.provider}.")
    return tuple(data.models)


def overrides(settings: Settings) -> tuple[_Entry, ...]:
    path = settings.ai_model_registry_file
    if path is None:
        return ()
    try:
        return _load(str(path), path.stat().st_mtime)
    except OSError:
        raise RegistryError("AI_MODEL_REGISTRY_FILE cannot be read.") from None


def _ollama(settings: Settings) -> list[ModelSpec]:
    names = list(settings.ai_ollama_models)
    if settings.ai_provider == "ollama":
        names.append(settings.ai_model)
    return [ModelSpec("ollama", name, name, "Local", "stable", 32_768, 4_096, "json_schema",
                      note="Runs on this server through loopback Ollama.")
            for name in dict.fromkeys(names) if valid_id("ollama", name)]


def registry(settings: Settings) -> list[ModelSpec]:
    """Built-ins, then configured Ollama models and legacy AI_MODEL, then file overrides."""
    specs = {s.key: s for s in BUILTIN}
    for spec in _ollama(settings):
        specs.setdefault(spec.key, spec)
    legacy = settings.ai_provider
    if legacy not in ("disabled", "ollama") and valid_id(legacy, settings.ai_model):
        # An operator-pinned model not in the catalogue stays usable, labelled as unverified.
        specs.setdefault(f"{legacy}:{settings.ai_model}", ModelSpec(
            legacy, settings.ai_model, settings.ai_model, "Custom", "stable", 32_768,
            settings.ai_max_output_tokens, "json_object", note="Configured with AI_MODEL; not in the verified registry."))
    for entry in overrides(settings):
        fields = {k: v for k, v in entry.model_dump(exclude_none=True).items()}
        for key in ("shutdown", "verified"):
            if key in fields:
                fields[key] = fields[key].isoformat()
        current = specs.get(f"{entry.provider}:{entry.id}")
        if current is None:
            missing = {"label", "status", "context_window", "max_output_tokens", "structured_output"} - set(fields)
            if missing:
                raise RegistryError(f"New registry model {entry.provider}:{entry.id} needs: "
                                    + ", ".join(sorted(missing)) + ".")
            fields.setdefault("family", "Custom")
            specs[f"{entry.provider}:{entry.id}"] = ModelSpec(**fields)
        else:
            specs[current.key] = replace(current, **fields)
    return list(specs.values())


def credential(settings: Settings, provider: str) -> str | None:
    """The provider's server-side key, or None when missing or blank. Never leaves the server."""
    field = AI_CREDENTIALS.get(provider)
    secret = getattr(settings, field) if field else None
    value = secret.get_secret_value().strip() if secret else ""
    return value or None


def unavailable_reason(settings: Settings, spec: ModelSpec, today: date | None = None) -> str | None:
    if spec.provider not in settings.ai_enabled_providers:
        return "provider_not_enabled"
    if spec.provider in AI_CREDENTIALS and credential(settings, spec.provider) is None:
        return "credentials_missing"
    explicit = spec.key in settings.ai_models
    if settings.ai_models and not explicit:
        return "not_allowed"
    if not spec.enabled and not explicit:
        return "disabled"
    if spec.retired(today) and not explicit:
        return "retired"
    # Bytes are a conservative token upper bound, so this proves the request fits the window.
    if settings.ai_max_input_bytes + min(settings.ai_max_output_tokens, spec.max_output_tokens) > spec.context_window:
        return "context_too_small"
    return None


def find(settings: Settings, provider: str, model: str) -> ModelSpec | None:
    return next((s for s in registry(settings) if s.provider == provider and s.id == model), None)


def available(settings: Settings, provider: str, model: str) -> ModelSpec | None:
    spec = find(settings, provider, model)
    return spec if spec is not None and unavailable_reason(settings, spec) is None else None


def default(settings: Settings) -> ModelSpec | None:
    """Explicit AI_DEFAULT_MODEL, then a legacy pinned AI_MODEL, then Gemini Flash, then the first usable."""
    if settings.ai_default_model:
        provider, _, model = settings.ai_default_model.partition(":")
        return available(settings, provider, model)  # never substitute a misconfigured default
    if settings.ai_provider != "disabled" and "ai_model" in settings.model_fields_set:
        # An operator-pinned model is used as configured or not at all; never replaced.
        return available(settings, settings.ai_provider, settings.ai_model)
    preferred = available(settings, *PREFERRED_DEFAULT)
    if preferred:
        return preferred
    order = {p: i for i, p in enumerate(settings.ai_enabled_providers)}
    usable = [s for s in registry(settings) if unavailable_reason(settings, s) is None]
    usable.sort(key=lambda s: order.get(s.provider, len(order)))
    return usable[0] if usable else None


def output_limit(settings: Settings, spec: ModelSpec) -> int:
    return min(settings.ai_max_output_tokens, spec.max_output_tokens)


def public(spec: ModelSpec, settings: Settings) -> dict:
    """Client view: capabilities and availability only. No credential material exists on a spec."""
    data = asdict(spec)
    data.pop("enabled")
    reason = unavailable_reason(settings, spec)
    return dict(data, key=spec.key, provider_label=PROVIDER_LABELS[spec.provider], kind=PROVIDER_KINDS[spec.provider],
                available=reason is None, unavailable_reason=reason, output_limit=output_limit(settings, spec),
                retired=spec.retired())


assert set(PROVIDER_LABELS) == set(AI_PROVIDER_NAMES)
