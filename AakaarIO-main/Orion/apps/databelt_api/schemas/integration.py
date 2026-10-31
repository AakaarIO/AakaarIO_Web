"""Request/response schemas for the third-party OAuth integration flow."""

from __future__ import annotations

from pydantic import BaseModel


class AuthorizationUrlResponse(BaseModel):
    authorization_url: str


class OAuthCallbackRequest(BaseModel):
    code: str
    redirect_uri: str


class OAuthTokenResponse(BaseModel):
    access_token: str
    refresh_token: str | None
    expires_in: int
    token_type: str


__all__ = ["AuthorizationUrlResponse", "OAuthCallbackRequest", "OAuthTokenResponse"]
