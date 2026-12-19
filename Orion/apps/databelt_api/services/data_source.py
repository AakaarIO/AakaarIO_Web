"""DataSource service.

Owns the credential lifecycle: encrypts on create/update, decrypts only for
the duration of a `test_connection`/`discover_schema` call, and never returns
plaintext or the encrypted blob to a caller (global_rule 6).
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
)
from apps.databelt_api.connectors.factory import build_connector
from apps.databelt_api.models.data_source import ConnectorType, DataSource
from apps.databelt_api.repositories.data_source import DataSourceRepository
from shared.audit.service import AuditService
from shared.security.vault import CredentialVault, EncryptedSecret


class InvalidSourceSettingsError(ValueError):
    """A source saved without what it needs to run (QA ORN-33). Mapped to 422."""


class DataSourceService:
    def __init__(
        self,
        session: AsyncSession,
        workspace_id: uuid.UUID,
        *,
        vault: CredentialVault | None = None,
    ) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = DataSourceRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)
        self._vault = vault or CredentialVault()

    # ── reads ─────────────────────────────────────────────────────────────

    def _check_settings(
        self,
        name: str,
        connector_type: ConnectorType,
        config: dict[str, Any],
        credential: str | None,
        *,
        keep_secret: bool = False,
    ) -> None:
        """Build the connector the way a run would, without connecting, so a source
        missing what it needs is refused when saved instead of failing later."""
        probe = DataSource(
            workspace_id=self._workspace_id, name=name, connector_type=connector_type, config=config
        )
        try:
            # the stored secret isn't decrypted for this: a placeholder stands in
            build_connector(
                probe, plaintext_credential=credential or ("kept" if keep_secret else None)
            )
        except (ConnectorError, ValueError) as exc:
            raise InvalidSourceSettingsError(str(exc)) from exc

    async def get(self, source_id: uuid.UUID) -> DataSource | None:
        return await self._repo.get(source_id)

    async def list(self, *, limit: int, offset: int) -> tuple[list[DataSource], int]:
        items = list(await self._repo.list(limit=limit, offset=offset))
        return items, await self._repo.count()

    # ── writes ────────────────────────────────────────────────────────────

    async def create(
        self,
        *,
        name: str,
        connector_type: ConnectorType,
        config: dict[str, Any],
        credential: str | None,
        actor_id: uuid.UUID | None,
    ) -> DataSource:
        self._check_settings(name, connector_type, config, credential)
        encrypted = self._vault.encrypt(credential).to_bytes() if credential else None
        source = await self._repo.create(
            name=name,
            connector_type=connector_type,
            config=config,
            encrypted_credential=encrypted,
            created_by=actor_id,
        )
        # `after` names the config keys only — never the credential, and not
        # even whether one was set (that's `has_credential` on reads).
        await self._audit.record(
            action="data_source.created",
            entity_type="data_source",
            entity_id=source.id,
            actor_id=actor_id,
            after={"name": name, "connector_type": connector_type.value},
        )
        return source

    async def update(
        self,
        source_id: uuid.UUID,
        *,
        actor_id: uuid.UUID | None,
        name: str | None = None,
        config: dict[str, Any] | None = None,
        credential: str | None = None,
    ) -> DataSource | None:
        existing = await self._repo.get(source_id)
        if existing is None:
            return None

        if config is not None:
            # the edited settings must still let the source run
            self._check_settings(
                name or existing.name,
                existing.connector_type,
                config,
                credential,
                keep_secret=existing.encrypted_credential is not None,
            )

        updates: dict[str, Any] = {}
        if name is not None:
            updates["name"] = name
        if config is not None:
            updates["config"] = config
        if credential is not None:
            updates["encrypted_credential"] = self._vault.encrypt(credential).to_bytes()

        updated = await self._repo.update(source_id, **updates)
        if updated is None:
            return None

        await self._audit.record(
            action="data_source.updated",
            entity_type="data_source",
            entity_id=source_id,
            actor_id=actor_id,
            after={"name": updated.name, "credential_rotated": credential is not None},
        )
        return updated

    async def delete(self, source_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._repo.delete(source_id)
        if deleted:
            await self._audit.record(
                action="data_source.deleted",
                entity_type="data_source",
                entity_id=source_id,
                actor_id=actor_id,
            )
        return deleted

    # ── connector operations ─────────────────────────────────────────────

    def _decrypt_credential(self, source: DataSource) -> str | None:
        if source.encrypted_credential is None:
            return None
        secret = EncryptedSecret.from_bytes(source.encrypted_credential)
        return self._vault.decrypt(secret)

    async def test_connection(
        self, source_id: uuid.UUID, *, actor_id: uuid.UUID | None
    ) -> ConnectionTestResult | None:
        source = await self._repo.get(source_id)
        if source is None:
            return None

        try:
            connector = build_connector(
                source, plaintext_credential=self._decrypt_credential(source)
            )
            result = connector.test_connection()
        except ConnectorError as exc:
            # The connector's own message is already scrubbed; a
            # ConnectorError raised by the factory (missing config) never
            # contained a credential to begin with.
            result = ConnectionTestResult(ok=False, message=str(exc))

        await self._repo.update(
            source_id,
            last_test_at=datetime.now(UTC),
            last_test_ok=result.ok,
            last_test_message=result.message,
        )
        # global_rule 4, and global_rule 6 in the same breath: the audit row
        # only ever gets the connector's pre-scrubbed message.
        await self._audit.record(
            action="data_source.connection_tested",
            entity_type="data_source",
            entity_id=source_id,
            actor_id=actor_id,
            after={"ok": result.ok, "message": result.message},
        )
        return result

    async def discover_schema(self, source_id: uuid.UUID) -> Sequence[ColumnSchema] | None:
        source = await self._repo.get(source_id)
        if source is None:
            return None
        connector = build_connector(source, plaintext_credential=self._decrypt_credential(source))
        return connector.discover_schema()

    async def get_connector(self, source_id: uuid.UUID) -> Connector | None:
        """Decrypt and build a ready-to-use `Connector` for this source.

        The one public entry point outside this class that needs the actual
        connector object (the ingestion worker) — everything else here
        returns data, never the connector or its decrypted credential.
        """
        source = await self._repo.get(source_id)
        if source is None:
            return None
        return build_connector(source, plaintext_credential=self._decrypt_credential(source))


__all__ = ["DataSourceService", "InvalidSourceSettingsError"]
