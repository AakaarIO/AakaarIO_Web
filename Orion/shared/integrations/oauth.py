"""The OAuth2 authorization-code client interface every third-party
integration implements — so a pipeline/webhook consumer depends on
`OAuthClient` alone, the same swappable-adapter shape as `Connector` and
`WarehouseAdapter`. `HubSpotOAuthClient` is the one fully concrete
implementation this phase ships (per the spec's own instruction: "implement
one concretely, stub the interface for the rest"); `SalesforceOAuthClient`
and `StripeOAuthClient` implement `authorization_url` (pure URL
construction, genuinely useful and testable on its own) but raise
`NotImplementedError` from `exchange_code`/`refresh` — those need a real
registered OAuth app and network egress this environment does not have.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from urllib.parse import urlencode


class OAuthError(Exception):
    """The provider rejected an authorization code or refresh token."""


@dataclass(frozen=True, slots=True)
class OAuthToken:
    access_token: str
    refresh_token: str | None
    expires_in: int
    token_type: str = "Bearer"


class OAuthClient(ABC):
    def __init__(self, *, client_id: str, client_secret: str, scope: str = "") -> None:
        self.client_id = client_id
        self.client_secret = client_secret
        self.scope = scope

    @abstractmethod
    def authorization_url(self, *, state: str, redirect_uri: str) -> str:
        """The URL to redirect the user to, to begin the consent flow."""

    @abstractmethod
    def exchange_code(self, *, code: str, redirect_uri: str) -> OAuthToken:
        """Trade a one-time authorization code for an access/refresh token."""

    @abstractmethod
    def refresh(self, *, refresh_token: str) -> OAuthToken:
        """Trade a refresh token for a new access token."""


class HubSpotOAuthClient(OAuthClient):
    _AUTHORIZE_URL = "https://app.hubspot.com/oauth/authorize"
    _TOKEN_URL = "https://api.hubapi.com/oauth/v1/token"

    def authorization_url(self, *, state: str, redirect_uri: str) -> str:
        params = {
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "scope": self.scope,
            "state": state,
        }
        return f"{self._AUTHORIZE_URL}?{urlencode(params)}"

    def exchange_code(self, *, code: str, redirect_uri: str) -> OAuthToken:
        return self._post_token(
            {
                "grant_type": "authorization_code",
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "redirect_uri": redirect_uri,
                "code": code,
            }
        )

    def refresh(self, *, refresh_token: str) -> OAuthToken:
        return self._post_token(
            {
                "grant_type": "refresh_token",
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "refresh_token": refresh_token,
            }
        )

    def _post_token(self, data: dict[str, str]) -> OAuthToken:
        import httpx

        try:
            response = httpx.post(self._TOKEN_URL, data=data, timeout=10.0)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise OAuthError(f"HubSpot token request failed: {exc}") from exc

        body = response.json()
        return OAuthToken(
            access_token=body["access_token"],
            refresh_token=body.get("refresh_token"),
            expires_in=int(body["expires_in"]),
        )


class SalesforceOAuthClient(OAuthClient):
    """Interface satisfied; token exchange not implemented — see the
    module docstring."""

    _AUTHORIZE_URL = "https://login.salesforce.com/services/oauth2/authorize"

    def authorization_url(self, *, state: str, redirect_uri: str) -> str:
        params = {
            "response_type": "code",
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "state": state,
        }
        return f"{self._AUTHORIZE_URL}?{urlencode(params)}"

    def exchange_code(self, *, code: str, redirect_uri: str) -> OAuthToken:
        raise NotImplementedError("Salesforce token exchange is not implemented in this phase")

    def refresh(self, *, refresh_token: str) -> OAuthToken:
        raise NotImplementedError("Salesforce token refresh is not implemented in this phase")


class StripeOAuthClient(OAuthClient):
    """Interface satisfied; token exchange not implemented — see the
    module docstring."""

    _AUTHORIZE_URL = "https://connect.stripe.com/oauth/authorize"

    def authorization_url(self, *, state: str, redirect_uri: str) -> str:
        params = {
            "response_type": "code",
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "scope": self.scope or "read_write",
            "state": state,
        }
        return f"{self._AUTHORIZE_URL}?{urlencode(params)}"

    def exchange_code(self, *, code: str, redirect_uri: str) -> OAuthToken:
        raise NotImplementedError("Stripe token exchange is not implemented in this phase")

    def refresh(self, *, refresh_token: str) -> OAuthToken:
        raise NotImplementedError("Stripe token refresh is not implemented in this phase")


__all__ = [
    "HubSpotOAuthClient",
    "OAuthClient",
    "OAuthError",
    "OAuthToken",
    "SalesforceOAuthClient",
    "StripeOAuthClient",
]
