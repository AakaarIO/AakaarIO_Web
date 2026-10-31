"""Request/response schemas for webhook subscriptions."""

from __future__ import annotations

import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from shared.webhooks.url_guard import UnsafeWebhookURLError, check_url


class WebhookSubscriptionCreate(BaseModel):
    url: str = Field(max_length=2000)
    event_types: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("url")
    @classmethod
    def _safe_url(cls, value: str) -> str:
        try:
            return check_url(value)
        except UnsafeWebhookURLError as exc:
            raise ValueError(str(exc)) from exc


class WebhookSubscriptionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    url: str
    event_types: list[str]
    is_active: bool
    last_test: dict | None = None  # the last verified test delivery (never the secret)

    @classmethod
    def of(cls, row: object) -> "WebhookSubscriptionRead":
        out = cls.model_validate(row)
        out.last_test = (getattr(row, "metadata_", None) or {}).get("last_test")
        return out


class WebhookUpdate(BaseModel):
    is_active: bool


class WebhookSubscriptionCreated(WebhookSubscriptionRead):
    """Creation response: the signing secret, shown exactly once (like an API
    key). Receivers verify X-Orion-Signature with it; it is never readable again."""

    secret: str


__all__ = ["WebhookSubscriptionCreate", "WebhookSubscriptionCreated", "WebhookSubscriptionRead", "WebhookUpdate"]
