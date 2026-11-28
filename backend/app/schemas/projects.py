from datetime import datetime, timezone
from typing import Annotated, Generic, TypeVar
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.models.project import Role


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    @field_validator("name", "description", check_fields=False)
    @classmethod
    def valid_text(cls, value):
        if value is not None and "\x00" in value:
            raise ValueError("Text contains a null character.")
        return value


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Description = Annotated[str, Field(max_length=2000)]


class ProjectCreate(Input):
    name: Name
    description: Description | None = None


class ProjectUpdate(Input):
    name: Name | None = None
    description: Description | None = None

    @model_validator(mode="after")
    def require_changes(self):
        if not self.model_fields_set or ("name" in self.model_fields_set and self.name is None):
            raise ValueError("Supply a project name or description.")
        return self


class RoleChange(Input):
    role: Role


class MemberCreate(RoleChange):
    user_id: UUID


class Transfer(Input):
    user_id: UUID


class TimestampResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def as_utc(cls, value: datetime) -> datetime:
        return value.astimezone(timezone.utc)


class ProjectResponse(TimestampResponse):
    id: UUID
    name: str
    description: str | None
    role: Role


class MemberResponse(TimestampResponse):
    project_id: UUID
    user_id: UUID
    role: Role


T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    next_cursor: UUID | None
