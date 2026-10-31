"""`authorization_url` construction — pure, no network — for all three
named integrations. `HubSpotOAuthClient` is the only one with a working
`exchange_code`/`refresh` (needs a real app + network, unverified here);
Salesforce/Stripe satisfy the interface but stub those two methods, per
the phase spec's own instruction.
"""

from __future__ import annotations

import pytest

from shared.integrations.oauth import (
    HubSpotOAuthClient,
    SalesforceOAuthClient,
    StripeOAuthClient,
)


def test_hubspot_authorization_url() -> None:
    client = HubSpotOAuthClient(client_id="abc123", client_secret="secret", scope="crm.read")
    url = client.authorization_url(state="xyz", redirect_uri="https://app.orion.dev/cb")
    assert url.startswith("https://app.hubspot.com/oauth/authorize?")
    assert "client_id=abc123" in url
    assert "state=xyz" in url
    assert "scope=crm.read" in url


def test_salesforce_authorization_url() -> None:
    client = SalesforceOAuthClient(client_id="sf-client", client_secret="s")
    url = client.authorization_url(state="s1", redirect_uri="https://app.orion.dev/cb")
    assert url.startswith("https://login.salesforce.com/services/oauth2/authorize?")
    assert "client_id=sf-client" in url


def test_stripe_authorization_url() -> None:
    client = StripeOAuthClient(client_id="stripe-client", client_secret="s")
    url = client.authorization_url(state="s1", redirect_uri="https://app.orion.dev/cb")
    assert url.startswith("https://connect.stripe.com/oauth/authorize?")
    assert "client_id=stripe-client" in url


def test_salesforce_token_exchange_is_stubbed() -> None:
    client = SalesforceOAuthClient(client_id="c", client_secret="s")
    with pytest.raises(NotImplementedError):
        client.exchange_code(code="x", redirect_uri="https://app.orion.dev/cb")


def test_stripe_token_refresh_is_stubbed() -> None:
    client = StripeOAuthClient(client_id="c", client_secret="s")
    with pytest.raises(NotImplementedError):
        client.refresh(refresh_token="x")
