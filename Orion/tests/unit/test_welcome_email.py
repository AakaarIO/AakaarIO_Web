from shared.notifications.email import welcome_body, workspace_id_body


def test_welcome_email_has_the_sign_in_details() -> None:
    body = welcome_body(
        name="Nia",
        workspace="AakaarIO",
        workspace_id="3f1c2a9e-0000-4000-8000-000000000001",
        role="Employee",
        url="https://orion.aakaario.com/login",
        email="nia@example.com",
        password="Start-Here-123",
    )
    assert "Email: nia@example.com" in body
    assert "Starting password: Start-Here-123" in body
    assert "Workspace ID: 3f1c2a9e-0000-4000-8000-000000000001" in body
    assert "https://orion.aakaario.com/login" in body


def test_workspace_id_email_has_no_password() -> None:
    body = workspace_id_body(
        name="Nia",
        workspace="AakaarIO",
        workspace_id="3f1c2a9e-0000-4000-8000-000000000001",
        url="https://orion.aakaario.com/login",
        email="nia@example.com",
    )
    assert "Workspace ID: 3f1c2a9e-0000-4000-8000-000000000001" in body
    assert "Email: nia@example.com" in body
    assert "Starting password:" not in body
