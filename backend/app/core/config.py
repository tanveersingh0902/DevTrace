from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from tempfile import gettempdir
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


# Hosted providers and the settings field holding their credential. Ollama is loopback-only.
AI_CREDENTIALS = {"openai": "openai_api_key", "gemini": "gemini_api_key", "groq": "groq_api_key"}
# Used only when AI_MODEL is not set. Operators should confirm current model availability.
AI_DEFAULT_MODELS = {"openai": "gpt-4o-mini", "gemini": "gemini-2.5-flash",
                     "groq": "llama-3.3-70b-versatile"}


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables or a local .env file."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    app_name: str = Field(default="DevTrace API", validation_alias="APP_NAME")
    app_env: str = Field(default="development", validation_alias="APP_ENV")
    api_v1_prefix: str = Field(default="/api/v1", validation_alias="API_V1_PREFIX")
    database_url: str = Field(
        default="postgresql+psycopg://devtrace:devtrace@localhost:5432/devtrace",
        validation_alias="DATABASE_URL",
    )
    cors_origins_raw: str = Field(
        default="http://localhost:5173", validation_alias="CORS_ORIGINS"
    )
    log_level: str = Field(default="INFO", validation_alias="LOG_LEVEL")
    database_pool_size: int = Field(default=5, validation_alias="DATABASE_POOL_SIZE")
    database_max_overflow: int = Field(default=10, validation_alias="DATABASE_MAX_OVERFLOW")
    registration_rate_limit: int = Field(
        default=5, ge=1, le=1000, validation_alias="REGISTRATION_RATE_LIMIT"
    )
    registration_rate_window_seconds: int = Field(
        default=3600, ge=1, le=86400, validation_alias="REGISTRATION_RATE_WINDOW_SECONDS"
    )

    jwt_signing_secret: SecretStr | None = Field(default=None, min_length=32)
    jwt_issuer: str = Field(default="devtrace", min_length=1)
    jwt_audience: str = Field(default="devtrace-api", min_length=1)
    access_token_minutes: int = Field(default=15, ge=1, le=60)
    refresh_session_days: int = Field(default=7, ge=1, le=90)
    login_rate_limit: int = Field(default=10, ge=1, le=1000)
    login_rate_window_seconds: int = Field(default=900, ge=1, le=86400)

    github_api_timeout_seconds: float = Field(default=10, gt=0, le=60)
    github_download_timeout_seconds: float = Field(default=30, gt=0, le=120)
    acquisition_timeout_seconds: float = Field(default=90, gt=0, le=600)
    acquisition_max_bytes: int = Field(default=32 * 1024 * 1024, ge=1, le=512 * 1024 * 1024)
    github_max_redirects: int = Field(default=1, ge=0, le=3)
    acquisition_temp_dir: Path = Field(default_factory=lambda: Path(gettempdir()) / "devtrace-acquisition")

    snapshot_storage_root: Path = Field(default_factory=lambda: Path.cwd() / ".local" / "snapshots")
    # Operator bearer token for GET /metrics. Unset = endpoint disabled.
    metrics_token: SecretStr | None = Field(default=None, min_length=32)
    zip_upload_max_bytes: int = Field(default=32 * 1024 * 1024, ge=1, le=512 * 1024 * 1024)
    source_max_bytes: int = Field(default=128 * 1024 * 1024, ge=1, le=1024 * 1024 * 1024)
    source_max_file_bytes: int = Field(default=16 * 1024 * 1024, ge=1, le=128 * 1024 * 1024)
    source_max_entries: int = Field(default=10000, ge=1, le=100000)
    source_max_depth: int = Field(default=20, ge=1, le=50)
    source_max_path: int = Field(default=180, ge=1, le=240)
    source_max_expansion: int = Field(default=100, ge=1, le=1000)
    source_processing_seconds: float = Field(default=30, gt=0, le=120)
    source_temp_max_bytes: int = Field(default=160 * 1024 * 1024, ge=1, le=2 * 1024 * 1024 * 1024)

    analysis_max_files: int = Field(default=10000, ge=1, le=100000)
    analysis_file_bytes: int = Field(default=512 * 1024, ge=1, le=8 << 20)
    analysis_max_records: int = Field(default=50000, ge=1, le=500000)
    analysis_memory_mb: int = Field(default=256, ge=32, le=2048)
    analysis_parse_seconds: float = Field(default=5, gt=0, le=60)
    job_max_attempts: int = Field(default=3, ge=1, le=10)
    job_max_active_per_project: int = Field(default=10, ge=1, le=1000)
    job_lease_seconds: float = Field(default=60, ge=5, le=3600)
    job_heartbeat_seconds: float = Field(default=15, gt=0, le=1800)
    job_timeout_seconds: float = Field(default=300, ge=1, le=7200)
    job_retry_base_seconds: float = Field(default=30, ge=0, le=3600)
    job_retry_max_seconds: float = Field(default=900, ge=0, le=86400)
    worker_poll_seconds: float = Field(default=2, gt=0, le=300)
    upload_retention_hours: float = Field(default=24, gt=0, le=24 * 90)
    storage_grace_hours: float = Field(default=1, ge=0, le=24 * 30)

    graph_max_nodes: int = Field(default=50000, ge=100, le=200000)
    graph_max_edges: int = Field(default=200000, ge=100, le=1000000)
    graph_max_traversal_depth: int = Field(default=10, ge=1, le=20)
    graph_max_neighborhood_size: int = Field(default=500, ge=10, le=5000)
    graph_max_scc_report: int = Field(default=100, ge=1, le=500)

    ai_provider: Literal["disabled", "openai", "ollama", "gemini", "groq"] = "disabled"
    # When AI_MODEL is unset, the active provider's default from AI_DEFAULT_MODELS is used.
    ai_model: str = Field(default="gpt-4o-mini", min_length=1, max_length=120,
                          pattern=r"^[a-zA-Z0-9._:/-]+$")
    # Credentials are server-side only: never serialized to clients, logs or other providers.
    openai_api_key: SecretStr | None = None
    gemini_api_key: SecretStr | None = None
    groq_api_key: SecretStr | None = None
    # json_object: provider JSON mode (default). json_schema: also send the answer schema to
    # providers that enforce it. Server-side validation is authoritative either way.
    ai_response_format: Literal["json_object", "json_schema"] = "json_object"
    # Gemini thinking tokens count against AI_MAX_OUTPUT_TOKENS. 0 disables thinking (Flash);
    # -1 is Gemini's dynamic budget, for models that cannot disable thinking (Pro).
    ai_gemini_thinking_budget: int = Field(default=0, ge=-1, le=4096)
    ai_timeout_seconds: float = Field(default=45, gt=0, le=120)
    ai_max_retries: int = Field(default=1, ge=0, le=2)
    ai_max_input_bytes: int = Field(default=24000, ge=256, le=64000)
    ai_max_output_tokens: int = Field(default=1500, ge=32, le=4096)
    ai_requests_per_minute: int = Field(default=10, ge=1, le=120)
    ai_max_concurrent: int = Field(default=2, ge=1, le=8)
    # Deliberately loopback-only; never accepts a URL supplied by repository content.
    ai_ollama_port: int = Field(default=11434, ge=1024, le=65535)
    ai_user_daily_tokens: int = Field(default=500000, ge=1000, le=10000000)
    ai_project_daily_tokens: int = Field(default=2000000, ge=1000, le=50000000)

    @model_validator(mode="after")
    def provider_defaults(self):
        if "ai_model" not in self.model_fields_set:
            self.ai_model = AI_DEFAULT_MODELS.get(self.ai_provider, self.ai_model)
        # The Gemini model name is part of the request path: allow one optional models/ prefix only.
        if self.ai_provider == "gemini" and not re.fullmatch(r"(models/)?[a-zA-Z0-9][a-zA-Z0-9._-]*",
                                                             self.ai_model):
            raise ValueError("AI_MODEL must be a plain Gemini model name such as gemini-2.5-flash.")
        if self.ai_gemini_thinking_budget >= self.ai_max_output_tokens:
            raise ValueError("AI_GEMINI_THINKING_BUDGET must be below AI_MAX_OUTPUT_TOKENS.")
        return self

    @model_validator(mode="after")
    def lease_timing(self):
        if self.job_heartbeat_seconds * 2 > self.job_lease_seconds:
            raise ValueError("JOB_HEARTBEAT_SECONDS must be at most half of JOB_LEASE_SECONDS.")
        if self.job_retry_max_seconds < self.job_retry_base_seconds:
            raise ValueError("JOB_RETRY_MAX_SECONDS must not be below JOB_RETRY_BASE_SECONDS.")
        return self

    @model_validator(mode="after")
    def production_safety(self):
        """APP_ENV=production refuses development defaults instead of running insecurely."""
        if self.app_env.lower() != "production":
            return self
        problems = []
        if self.jwt_signing_secret is None:
            problems.append("JWT_SIGNING_SECRET must be set")
        if any(not origin.startswith("https://") for origin in self.cors_origins):
            problems.append("CORS_ORIGINS must list only https:// origins")
        if "devtrace:devtrace@" in self.database_url:
            problems.append("DATABASE_URL must not use the development credentials")
        if self.log_level.upper() == "DEBUG":
            problems.append("LOG_LEVEL must not be DEBUG")
        key = AI_CREDENTIALS.get(self.ai_provider)
        if key and getattr(self, key) is None:
            problems.append(f"{key.upper()} must be set when AI_PROVIDER={self.ai_provider}")
        if problems:
            raise ValueError("Unsafe production configuration: " + "; ".join(problems) + ".")
        return self

    @field_validator("acquisition_temp_dir", "snapshot_storage_root")
    @classmethod
    def absolute_temp_root(cls, value: Path) -> Path:
        if not value.is_absolute() or ".." in value.parts or value == Path(value.anchor):
            raise ValueError("Use an absolute application-owned temporary directory.")
        return value

    @field_validator("cors_origins_raw")
    @classmethod
    def explicit_origins(cls, value: str) -> str:
        if any(origin.strip() in {"*", "null"} for origin in value.split(",")):
            raise ValueError("Credentialed CORS requires explicit trusted origins.")
        return value

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
