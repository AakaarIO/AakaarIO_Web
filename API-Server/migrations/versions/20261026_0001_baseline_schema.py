"""baseline schema

Revision ID: 0001
Revises: 
Create Date: 2026-10-26 21:53:06.352170
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0001'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ = sqlmodel



# The baseline is safe on every database:
#  * empty: creates all tables and indexes;
#  * made by create_all before migrations existed: skips what is there, creates
#    what is missing, and adds columns newer models have (a NOT NULL column
#    without a default is added as nullable, since old rows have no value).
#    Type differences in such databases are fixed by the revisions after this.
_TABLES: dict[str, set[str]] = {}
_INDEXES: set[str] = set()


def _load_existing() -> None:
    insp = sa.inspect(op.get_bind())
    _TABLES.clear()
    _INDEXES.clear()
    for name in insp.get_table_names():
        _TABLES[name] = {c["name"] for c in insp.get_columns(name)}
        _INDEXES.update(i["name"] for i in insp.get_indexes(name) if i.get("name"))


def _create_table(name: str, *elements, **kw) -> None:
    if name not in _TABLES:
        op.create_table(name, *elements, **kw)
        return
    for col in elements:
        if isinstance(col, sa.Column) and col.name not in _TABLES[name]:
            if not col.nullable and col.server_default is None:
                col = col.copy()
                col.nullable = True
            op.add_column(name, col)


def _index(table: str, name: str, columns: list[str], unique: bool = False) -> None:
    if name not in _INDEXES:
        op.create_index(name, table, columns, unique=unique)


def upgrade() -> None:
    _load_existing()
    _create_table('audit_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('event_type', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('task_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('actor_type', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('sequence', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('audit_events', 'ix_audit_events_created_at', ['created_at'], unique=False)
    _index('audit_events', 'ix_audit_events_event_type', ['event_type'], unique=False)
    _index('audit_events', 'ix_audit_events_project_id', ['project_id'], unique=False)
    _index('audit_events', 'ix_audit_events_sequence', ['sequence'], unique=False)
    _index('audit_events', 'ix_audit_events_task_id', ['task_id'], unique=False)

    _create_table('billing_accounts',
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('plan_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('price_book_version', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(length=24), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('user_id')
    )
    _create_table('billing_addon_subscriptions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('addon_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('quantity', sa.Integer(), nullable=False),
    sa.Column('app_ids', sa.JSON(), nullable=True),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('source', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('order_id', sa.Integer(), nullable=True),
    sa.Column('period_start', sa.DateTime(), nullable=False),
    sa.Column('period_end', sa.DateTime(), nullable=True),
    sa.Column('cancel_at_period_end', sa.Boolean(), nullable=False),
    sa.Column('pending_quantity', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('billing_addon_subscriptions', 'ix_billing_addon_subscriptions_user_id', ['user_id'], unique=False)

    _create_table('billing_credit_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('credits', sa.Integer(), nullable=False),
    sa.Column('task_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=True),
    sa.Column('estimate_min', sa.Integer(), nullable=True),
    sa.Column('estimate_max', sa.Integer(), nullable=True),
    sa.Column('model_mix', sa.JSON(), nullable=True),
    sa.Column('cost_inr', sa.Float(), nullable=True),
    sa.Column('plan_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('note', sqlmodel.sql.sqltypes.AutoString(length=200), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('billing_credit_events', 'ix_billing_credit_events_at', ['at'], unique=False)
    _index('billing_credit_events', 'ix_billing_credit_events_user_id', ['user_id'], unique=False)

    _create_table('billing_entitlement_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(length=24), nullable=False),
    sa.Column('addon_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=True),
    sa.Column('subscription_id', sa.Integer(), nullable=True),
    sa.Column('order_id', sa.Integer(), nullable=True),
    sa.Column('detail', sa.JSON(), nullable=True),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('billing_entitlement_events', 'ix_billing_entitlement_events_at', ['at'], unique=False)
    _index('billing_entitlement_events', 'ix_billing_entitlement_events_user_id', ['user_id'], unique=False)

    _create_table('billing_orders',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('lines', sa.JSON(), nullable=True),
    sa.Column('cart_key', sqlmodel.sql.sqltypes.AutoString(length=200), nullable=False),
    sa.Column('subtotal_paise', sa.Integer(), nullable=False),
    sa.Column('gst_paise', sa.Integer(), nullable=False),
    sa.Column('total_paise', sa.Integer(), nullable=False),
    sa.Column('currency', sqlmodel.sql.sqltypes.AutoString(length=3), nullable=False),
    sa.Column('plan_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('price_book_version', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('provider', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('provider_order_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=True),
    sa.Column('payment_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=True),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('status_note', sqlmodel.sql.sqltypes.AutoString(length=240), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('paid_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('provider_order_id')
    )
    _index('billing_orders', 'ix_billing_orders_cart_key', ['cart_key'], unique=False)
    _index('billing_orders', 'ix_billing_orders_user_id', ['user_id'], unique=False)

    _create_table('billing_plan_terms',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('plan_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('interval', sqlmodel.sql.sqltypes.AutoString(length=8), nullable=False),
    sa.Column('order_id', sa.Integer(), nullable=False),
    sa.Column('period_start', sa.DateTime(), nullable=False),
    sa.Column('period_end', sa.DateTime(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('billing_plan_terms', 'ix_billing_plan_terms_order_id', ['order_id'], unique=False)
    _index('billing_plan_terms', 'ix_billing_plan_terms_user_id', ['user_id'], unique=False)

    _create_table('billing_provider_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('provider', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('event_id', sqlmodel.sql.sqltypes.AutoString(length=255), nullable=False),
    sa.Column('type', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('order_id', sa.Integer(), nullable=True),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('event_id')
    )
    _index('billing_provider_events', 'ix_billing_provider_events_order_id', ['order_id'], unique=False)

    _create_table('billing_usage_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('meter', sqlmodel.sql.sqltypes.AutoString(length=24), nullable=False),
    sa.Column('quantity', sa.Integer(), nullable=False),
    sa.Column('ref', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('billing_usage_events', 'ix_billing_usage_events_at', ['at'], unique=False)
    _index('billing_usage_events', 'ix_billing_usage_events_user_id', ['user_id'], unique=False)

    _create_table('boss_artifacts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('run_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('agent', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('attempt', sa.Integer(), nullable=False),
    sa.Column('files', sa.JSON(), nullable=True),
    sa.Column('result', sa.JSON(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('boss_artifacts', 'ix_boss_artifacts_run_id', ['run_id'], unique=False)

    _create_table('boss_messages',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('run_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('agent', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('phase', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('text', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('dedupe_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('boss_messages', 'ix_boss_messages_at', ['at'], unique=False)
    _index('boss_messages', 'ix_boss_messages_dedupe_key', ['dedupe_key'], unique=False)
    _index('boss_messages', 'ix_boss_messages_run_id', ['run_id'], unique=False)

    _create_table('boss_reviews',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('run_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('stage', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('submitted_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('reviewer', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('submission', sa.JSON(), nullable=True),
    sa.Column('decision', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('passed_criteria', sa.JSON(), nullable=True),
    sa.Column('failed_criteria', sa.JSON(), nullable=True),
    sa.Column('evidence', sa.JSON(), nullable=True),
    sa.Column('required_fixes', sa.JSON(), nullable=True),
    sa.Column('next_owner', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('retry_count', sa.Integer(), nullable=False),
    sa.Column('next_action', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('boss_reviews', 'ix_boss_reviews_at', ['at'], unique=False)
    _index('boss_reviews', 'ix_boss_reviews_run_id', ['run_id'], unique=False)
    _index('boss_reviews', 'ix_boss_reviews_stage', ['stage'], unique=False)

    _create_table('boss_runs',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('user_email', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('requirement', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('request_type', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('plan', sa.JSON(), nullable=True),
    sa.Column('tasks', sa.JSON(), nullable=True),
    sa.Column('gate', sa.JSON(), nullable=True),
    sa.Column('release', sa.JSON(), nullable=True),
    sa.Column('monitoring', sa.JSON(), nullable=True),
    sa.Column('approvals', sa.JSON(), nullable=True),
    sa.Column('transitions', sa.JSON(), nullable=True),
    sa.Column('retry_limit', sa.Integer(), nullable=False),
    sa.Column('report', sa.JSON(), nullable=True),
    sa.Column('error', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('lease_until', sa.DateTime(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('boss_runs', 'ix_boss_runs_created_at', ['created_at'], unique=False)
    _index('boss_runs', 'ix_boss_runs_project_id', ['project_id'], unique=False)
    _index('boss_runs', 'ix_boss_runs_status', ['status'], unique=False)
    _index('boss_runs', 'ix_boss_runs_user_id', ['user_id'], unique=False)

    _create_table('boss_stage_gates',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('run_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('stage', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('detail', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('last_decision', sa.JSON(), nullable=True),
    sa.Column('history', sa.JSON(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('boss_stage_gates', 'ix_boss_stage_gates_run_id', ['run_id'], unique=False)
    _index('boss_stage_gates', 'ix_boss_stage_gates_stage', ['stage'], unique=False)
    _index('boss_stage_gates', 'ix_boss_stage_gates_status', ['status'], unique=False)

    _create_table('canvasroom',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _create_table('catalog_assets',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('category', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('collection', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('style', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('tier', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('description', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('tags', sa.JSON(), nullable=True),
    sa.Column('devices', sa.JSON(), nullable=True),
    sa.Column('frameworks', sa.JSON(), nullable=True),
    sa.Column('dependencies', sa.JSON(), nullable=True),
    sa.Column('source', sa.Text(), nullable=True),
    sa.Column('source_lang', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('file_name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('canvas_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('docs', sa.Text(), nullable=True),
    sa.Column('license', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('attribution', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('published', sa.Boolean(), nullable=False),
    sa.Column('added_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('catalog_assets', 'ix_catalog_assets_added_at', ['added_at'], unique=False)
    _index('catalog_assets', 'ix_catalog_assets_category', ['category'], unique=False)
    _index('catalog_assets', 'ix_catalog_assets_collection', ['collection'], unique=False)
    _index('catalog_assets', 'ix_catalog_assets_kind', ['kind'], unique=False)
    _index('catalog_assets', 'ix_catalog_assets_style', ['style'], unique=False)
    _index('catalog_assets', 'ix_catalog_assets_tier', ['tier'], unique=False)

    _create_table('catalog_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('item_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('action', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('catalog_events', 'ix_catalog_events_action', ['action'], unique=False)
    _index('catalog_events', 'ix_catalog_events_at', ['at'], unique=False)
    _index('catalog_events', 'ix_catalog_events_item_id', ['item_id'], unique=False)
    _index('catalog_events', 'ix_catalog_events_kind', ['kind'], unique=False)
    _index('catalog_events', 'ix_catalog_events_user_id', ['user_id'], unique=False)

    _create_table('catalog_favorites',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('item_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('collection', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'kind', 'item_id', name='uq_catalog_fav')
    )
    _index('catalog_favorites', 'ix_catalog_favorites_user_id', ['user_id'], unique=False)

    _create_table('catalog_templates',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('category', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('style', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('tier', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('description', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('frameworks', sa.JSON(), nullable=True),
    sa.Column('responsive', sa.JSON(), nullable=True),
    sa.Column('features', sa.JSON(), nullable=True),
    sa.Column('pages', sa.JSON(), nullable=True),
    sa.Column('tags', sa.JSON(), nullable=True),
    sa.Column('prompt', sa.Text(), nullable=True),
    sa.Column('mode', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('preview', sa.JSON(), nullable=True),
    sa.Column('badge', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('license', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('published', sa.Boolean(), nullable=False),
    sa.Column('added_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('catalog_templates', 'ix_catalog_templates_added_at', ['added_at'], unique=False)
    _index('catalog_templates', 'ix_catalog_templates_category', ['category'], unique=False)
    _index('catalog_templates', 'ix_catalog_templates_style', ['style'], unique=False)
    _index('catalog_templates', 'ix_catalog_templates_tier', ['tier'], unique=False)

    _create_table('deploy_applications',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('deploy_applications', 'ix_deploy_applications_owner_id', ['owner_id'], unique=False)

    _create_table('deploy_audit',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('actor', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('action', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('target', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('deploy_audit', 'ix_deploy_audit_application_id', ['application_id'], unique=False)

    _create_table('deploy_worker',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('checked_at', sa.DateTime(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _create_table('escalation_tickets',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('task_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('agent_id', sa.Integer(), nullable=False),
    sa.Column('reason', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('attempt_history', sa.JSON(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('resolved', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('escalation_tickets', 'ix_escalation_tickets_project_id', ['project_id'], unique=False)
    _index('escalation_tickets', 'ix_escalation_tickets_task_id', ['task_id'], unique=False)

    _create_table('generation_tasks',
    sa.Column('task_id', sa.Uuid(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('agent_id', sa.Integer(), nullable=False),
    sa.Column('task_type', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('retry_count', sa.Integer(), nullable=False),
    sa.Column('depends_on', sa.JSON(), nullable=True),
    sa.Column('requirement', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('payload_hash', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('artifact_key', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('last_feedback', sa.JSON(), nullable=True),
    sa.Column('celery_task_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('dispatched_at', sa.DateTime(), nullable=True),
    sa.Column('completed_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('task_id')
    )
    _index('generation_tasks', 'ix_generation_tasks_project_id', ['project_id'], unique=False)
    _index('generation_tasks', 'ix_generation_tasks_status', ['status'], unique=False)
    _index('generation_tasks', 'ix_generation_tasks_user_id', ['user_id'], unique=False)

    _create_table('maint_activity',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('text', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('actor', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('data', sa.JSON(), nullable=True),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_activity', 'ix_maint_activity_at', ['at'], unique=False)
    _index('maint_activity', 'ix_maint_activity_project_id', ['project_id'], unique=False)

    _create_table('maint_analyses',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('result', sa.JSON(), nullable=True),
    sa.Column('created_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_analyses', 'ix_maint_analyses_created_at', ['created_at'], unique=False)
    _index('maint_analyses', 'ix_maint_analyses_project_id', ['project_id'], unique=False)

    _create_table('maint_channels',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('label', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('recipients', sa.JSON(), nullable=True),
    sa.Column('target_enc', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('secret_enc', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('min_severity', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('enabled', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_channels', 'ix_maint_channels_project_id', ['project_id'], unique=False)

    _create_table('maint_checks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('component_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('ok', sa.Boolean(), nullable=False),
    sa.Column('status_code', sa.Integer(), nullable=True),
    sa.Column('latency_ms', sa.Integer(), nullable=True),
    sa.Column('summary', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('evidence', sa.JSON(), nullable=True),
    sa.Column('findings', sa.JSON(), nullable=True),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('checked_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_checks', 'ix_maint_checks_checked_at', ['checked_at'], unique=False)
    _index('maint_checks', 'ix_maint_checks_component_id', ['component_id'], unique=False)
    _index('maint_checks', 'ix_maint_checks_project_id', ['project_id'], unique=False)

    _create_table('maint_components',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('config', sa.JSON(), nullable=True),
    sa.Column('secret_enc', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('enabled', sa.Boolean(), nullable=False),
    sa.Column('interval_s', sa.Integer(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status_detail', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('last_checked_at', sa.DateTime(), nullable=True),
    sa.Column('next_run_at', sa.DateTime(), nullable=True),
    sa.Column('consecutive_failures', sa.Integer(), nullable=False),
    sa.Column('consecutive_successes', sa.Integer(), nullable=False),
    sa.Column('job_errors', sa.Integer(), nullable=False),
    sa.Column('lease_owner', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('lease_until', sa.DateTime(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_components', 'ix_maint_components_next_run_at', ['next_run_at'], unique=False)
    _index('maint_components', 'ix_maint_components_project_id', ['project_id'], unique=False)

    _create_table('maint_events',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('incident_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('text', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('data', sa.JSON(), nullable=True),
    sa.Column('actor', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_events', 'ix_maint_events_at', ['at'], unique=False)
    _index('maint_events', 'ix_maint_events_incident_id', ['incident_id'], unique=False)

    _create_table('maint_incidents',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('component_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('dedupe_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('category', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('severity', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('environment', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('impact', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('affected', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('detail', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('occurrences', sa.Integer(), nullable=False),
    sa.Column('first_seen', sa.DateTime(), nullable=False),
    sa.Column('last_seen', sa.DateTime(), nullable=False),
    sa.Column('resolved_at', sa.DateTime(), nullable=True),
    sa.Column('related_deployment', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('diagnosis', sa.JSON(), nullable=True),
    sa.Column('assignee', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('notified', sa.JSON(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_incidents', 'ix_maint_incidents_component_id', ['component_id'], unique=False)
    _index('maint_incidents', 'ix_maint_incidents_dedupe_key', ['dedupe_key'], unique=False)
    _index('maint_incidents', 'ix_maint_incidents_project_id', ['project_id'], unique=False)
    _index('maint_incidents', 'ix_maint_incidents_status', ['status'], unique=False)

    _create_table('maint_members',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('email', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('uid', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('role', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('added_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'email', name='uq_maint_member')
    )
    _index('maint_members', 'ix_maint_members_email', ['email'], unique=False)
    _index('maint_members', 'ix_maint_members_project_id', ['project_id'], unique=False)
    _index('maint_members', 'ix_maint_members_uid', ['uid'], unique=False)

    _create_table('maint_notices',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('incident_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('channel', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('recipient', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('event', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('body', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('severity', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('detail', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('read', sa.Boolean(), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_notices', 'ix_maint_notices_at', ['at'], unique=False)
    _index('maint_notices', 'ix_maint_notices_incident_id', ['incident_id'], unique=False)
    _index('maint_notices', 'ix_maint_notices_project_id', ['project_id'], unique=False)

    _create_table('maint_prefs',
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('dashboard', sa.JSON(), nullable=True),
    sa.Column('budgets', sa.JSON(), nullable=True),
    sa.Column('cost_rates', sa.JSON(), nullable=True),
    sa.Column('reports', sa.JSON(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('project_id')
    )
    _create_table('maint_projects',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('description', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('url', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('environment', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_type', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('framework', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('hosting', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('source', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('site_project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('verified', sa.Boolean(), nullable=False),
    sa.Column('verify_token', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('ingest_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('policy', sa.JSON(), nullable=True),
    sa.Column('alerting', sa.JSON(), nullable=True),
    sa.Column('paused_until', sa.DateTime(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_projects', 'ix_maint_projects_ingest_key', ['ingest_key'], unique=False)
    _index('maint_projects', 'ix_maint_projects_owner_uid', ['owner_uid'], unique=False)
    _index('maint_projects', 'ix_maint_projects_site_project_id', ['site_project_id'], unique=False)

    _create_table('maint_repairs',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('incident_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('action', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('params', sa.JSON(), nullable=True),
    sa.Column('plan', sa.JSON(), nullable=True),
    sa.Column('risk', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('required_role', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('requires_approval', sa.Boolean(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('proposed_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('approved_by', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('approved_at', sa.DateTime(), nullable=True),
    sa.Column('executed_by', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('result', sa.JSON(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('finished_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_repairs', 'ix_maint_repairs_incident_id', ['incident_id'], unique=False)
    _index('maint_repairs', 'ix_maint_repairs_project_id', ['project_id'], unique=False)
    _index('maint_repairs', 'ix_maint_repairs_status', ['status'], unique=False)

    _create_table('maint_seo_audits',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('idempotency_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('trigger', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('schedule_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('detail', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('max_retries', sa.Integer(), nullable=False),
    sa.Column('max_pages', sa.Integer(), nullable=False),
    sa.Column('pages_crawled', sa.Integer(), nullable=False),
    sa.Column('health', sa.Integer(), nullable=True),
    sa.Column('counts', sa.JSON(), nullable=True),
    sa.Column('summary', sa.JSON(), nullable=True),
    sa.Column('diff', sa.JSON(), nullable=True),
    sa.Column('baseline_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('cost', sa.JSON(), nullable=True),
    sa.Column('lease_until', sa.DateTime(), nullable=True),
    sa.Column('created_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('started_at', sa.DateTime(), nullable=True),
    sa.Column('finished_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'idempotency_key', name='uq_maint_seo_audit_idem')
    )
    _index('maint_seo_audits', 'ix_maint_seo_audits_created_at', ['created_at'], unique=False)
    _index('maint_seo_audits', 'ix_maint_seo_audits_project_id', ['project_id'], unique=False)
    _index('maint_seo_audits', 'ix_maint_seo_audits_status', ['status'], unique=False)

    _create_table('maint_seo_configs',
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('enabled', sa.Boolean(), nullable=False),
    sa.Column('start_path', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('include_paths', sa.JSON(), nullable=True),
    sa.Column('exclude_paths', sa.JSON(), nullable=True),
    sa.Column('max_pages', sa.Integer(), nullable=False),
    sa.Column('max_depth', sa.Integer(), nullable=False),
    sa.Column('timeout_s', sa.Integer(), nullable=False),
    sa.Column('respect_robots', sa.Boolean(), nullable=False),
    sa.Column('budget', sa.JSON(), nullable=True),
    sa.Column('rules', sa.JSON(), nullable=True),
    sa.Column('state', sa.JSON(), nullable=True),
    sa.Column('updated_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('project_id')
    )
    _create_table('maint_seo_findings',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('fingerprint', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('rule', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('category', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('severity', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('url', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('evidence', sa.JSON(), nullable=True),
    sa.Column('how', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('diagnosis', sa.JSON(), nullable=True),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('deferred_until', sa.DateTime(), nullable=True),
    sa.Column('note', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('history', sa.JSON(), nullable=True),
    sa.Column('first_audit_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('last_audit_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('first_seen', sa.DateTime(), nullable=False),
    sa.Column('last_seen', sa.DateTime(), nullable=False),
    sa.Column('resolved_at', sa.DateTime(), nullable=True),
    sa.Column('regressions', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'fingerprint', name='uq_maint_seo_finding')
    )
    _index('maint_seo_findings', 'ix_maint_seo_findings_project_id', ['project_id'], unique=False)
    _index('maint_seo_findings', 'ix_maint_seo_findings_status', ['status'], unique=False)

    _create_table('maint_seo_pages',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('audit_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('url', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sa.Integer(), nullable=True),
    sa.Column('ms', sa.Integer(), nullable=False),
    sa.Column('data', sa.JSON(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_seo_pages', 'ix_maint_seo_pages_audit_id', ['audit_id'], unique=False)

    _create_table('maint_seo_schedules',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('enabled', sa.Boolean(), nullable=False),
    sa.Column('frequency', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('time_of_day', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('weekday', sa.Integer(), nullable=False),
    sa.Column('day_of_month', sa.Integer(), nullable=False),
    sa.Column('interval_hours', sa.Integer(), nullable=False),
    sa.Column('timezone', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('window_minutes', sa.Integer(), nullable=False),
    sa.Column('catch_up', sa.Boolean(), nullable=False),
    sa.Column('max_pages', sa.Integer(), nullable=True),
    sa.Column('max_retries', sa.Integer(), nullable=False),
    sa.Column('next_run_at', sa.DateTime(), nullable=True),
    sa.Column('last_run_at', sa.DateTime(), nullable=True),
    sa.Column('last_status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('last_detail', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('lease_owner', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('lease_until', sa.DateTime(), nullable=True),
    sa.Column('created_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('maint_seo_schedules', 'ix_maint_seo_schedules_next_run_at', ['next_run_at'], unique=False)
    _index('maint_seo_schedules', 'ix_maint_seo_schedules_project_id', ['project_id'], unique=False)

    _create_table('maint_signals',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('fingerprint', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('message', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('route', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('release', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('count', sa.Integer(), nullable=False),
    sa.Column('window_count', sa.Integer(), nullable=False),
    sa.Column('value', sa.Float(), nullable=True),
    sa.Column('first_seen', sa.DateTime(), nullable=False),
    sa.Column('last_seen', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'fingerprint', name='uq_maint_signal')
    )
    _index('maint_signals', 'ix_maint_signals_last_seen', ['last_seen'], unique=False)
    _index('maint_signals', 'ix_maint_signals_project_id', ['project_id'], unique=False)

    _create_table('maint_task_messages',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('task_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('agent', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('text', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('data', sa.JSON(), nullable=True),
    sa.Column('dedupe_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('task_id', 'dedupe_key', name='uq_maint_task_msg')
    )
    _index('maint_task_messages', 'ix_maint_task_messages_at', ['at'], unique=False)
    _index('maint_task_messages', 'ix_maint_task_messages_project_id', ['project_id'], unique=False)
    _index('maint_task_messages', 'ix_maint_task_messages_task_id', ['task_id'], unique=False)

    _create_table('maint_tasks',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('incident_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('parent_task_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('idempotency_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('handoff', sa.JSON(), nullable=True),
    sa.Column('review', sa.JSON(), nullable=True),
    sa.Column('approach', sa.JSON(), nullable=True),
    sa.Column('attempts', sa.JSON(), nullable=True),
    sa.Column('retry_count', sa.Integer(), nullable=False),
    sa.Column('max_retries', sa.Integer(), nullable=False),
    sa.Column('failure_reason', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('approvals', sa.JSON(), nullable=True),
    sa.Column('quality_gate', sa.JSON(), nullable=True),
    sa.Column('health_gate', sa.JSON(), nullable=True),
    sa.Column('final_report', sa.JSON(), nullable=True),
    sa.Column('transitions', sa.JSON(), nullable=True),
    sa.Column('lease_until', sa.DateTime(), nullable=True),
    sa.Column('created_by', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'idempotency_key', name='uq_maint_task_idem')
    )
    _index('maint_tasks', 'ix_maint_tasks_created_at', ['created_at'], unique=False)
    _index('maint_tasks', 'ix_maint_tasks_incident_id', ['incident_id'], unique=False)
    _index('maint_tasks', 'ix_maint_tasks_project_id', ['project_id'], unique=False)
    _index('maint_tasks', 'ix_maint_tasks_status', ['status'], unique=False)

    _create_table('maint_usage',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('minute', sa.DateTime(), nullable=False),
    sa.Column('provider', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('model', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('agent', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('env', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('requests', sa.Integer(), nullable=False),
    sa.Column('errors_4xx', sa.Integer(), nullable=False),
    sa.Column('errors_5xx', sa.Integer(), nullable=False),
    sa.Column('rate_limited', sa.Integer(), nullable=False),
    sa.Column('timeouts', sa.Integer(), nullable=False),
    sa.Column('retries', sa.Integer(), nullable=False),
    sa.Column('input_tokens', sa.Integer(), nullable=False),
    sa.Column('output_tokens', sa.Integer(), nullable=False),
    sa.Column('cached_tokens', sa.Integer(), nullable=False),
    sa.Column('cost_reported', sa.Float(), nullable=False),
    sa.Column('cost_estimated', sa.Float(), nullable=False),
    sa.Column('unpriced_requests', sa.Integer(), nullable=False),
    sa.Column('latency_sum', sa.Integer(), nullable=False),
    sa.Column('latency_hist', sa.JSON(), nullable=True),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'minute', 'provider', 'model', 'agent', 'env', name='uq_maint_usage_bucket')
    )
    _index('maint_usage', 'ix_maint_usage_minute', ['minute'], unique=False)
    _index('maint_usage', 'ix_maint_usage_project_id', ['project_id'], unique=False)

    _create_table('password_resets',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('email', sqlmodel.sql.sqltypes.AutoString(length=320), nullable=False),
    sa.Column('code_hash', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('token_hash', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=True),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('expires_at', sa.DateTime(), nullable=False),
    sa.Column('verified_at', sa.DateTime(), nullable=True),
    sa.Column('token_expires_at', sa.DateTime(), nullable=True),
    sa.Column('used_at', sa.DateTime(), nullable=True),
    sa.Column('cancelled', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('password_resets', 'ix_password_resets_email', ['email'], unique=False)
    _index('password_resets', 'ix_password_resets_token_hash', ['token_hash'], unique=False)

    _create_table('pricing_inquiries',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('kind', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('plan_id', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('currency', sqlmodel.sql.sqltypes.AutoString(length=3), nullable=False),
    sa.Column('interval', sqlmodel.sql.sqltypes.AutoString(length=8), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(length=120), nullable=False),
    sa.Column('email', sqlmodel.sql.sqltypes.AutoString(length=200), nullable=False),
    sa.Column('company', sqlmodel.sql.sqltypes.AutoString(length=160), nullable=False),
    sa.Column('team_size', sqlmodel.sql.sqltypes.AutoString(length=40), nullable=False),
    sa.Column('interests', sa.JSON(), nullable=True),
    sa.Column('message', sa.Text(), nullable=True),
    sa.Column('user_id', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=True),
    sa.Column('price_book_version', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _create_table('sitehost_deployments',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('target_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('env', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('stage', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('framework', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('mode', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('commit', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('file_count', sa.Integer(), nullable=False),
    sa.Column('total_bytes', sa.Integer(), nullable=False),
    sa.Column('source_sha256', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('artifact_sha256', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('idempotency_key', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('cancel_requested', sa.Boolean(), nullable=False),
    sa.Column('error_code', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('error_message', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('started_at', sa.DateTime(), nullable=True),
    sa.Column('finished_at', sa.DateTime(), nullable=True),
    sa.Column('live_at', sa.DateTime(), nullable=True),
    sa.Column('lease_owner', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('lease_until', sa.DateTime(), nullable=True),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('owner_uid', 'idempotency_key', name='uq_sitehost_idempotency')
    )
    _index('sitehost_deployments', 'ix_sitehost_deployments_created_at', ['created_at'], unique=False)
    _index('sitehost_deployments', 'ix_sitehost_deployments_idempotency_key', ['idempotency_key'], unique=False)
    _index('sitehost_deployments', 'ix_sitehost_deployments_lease_owner', ['lease_owner'], unique=False)
    _index('sitehost_deployments', 'ix_sitehost_deployments_owner_uid', ['owner_uid'], unique=False)
    _index('sitehost_deployments', 'ix_sitehost_deployments_project_id', ['project_id'], unique=False)
    _index('sitehost_deployments', 'ix_sitehost_deployments_status', ['status'], unique=False)
    _index('sitehost_deployments', 'ix_sitehost_deployments_target_id', ['target_id'], unique=False)

    _create_table('sitehost_domains',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('env', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('hostname', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('token', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('ownership_ok', sa.Boolean(), nullable=False),
    sa.Column('routing_ok', sa.Boolean(), nullable=False),
    sa.Column('last_error', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('last_checked_at', sa.DateTime(), nullable=True),
    sa.Column('verified_at', sa.DateTime(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('sitehost_domains', 'ix_sitehost_domains_hostname', ['hostname'], unique=True)
    _index('sitehost_domains', 'ix_sitehost_domains_owner_uid', ['owner_uid'], unique=False)
    _index('sitehost_domains', 'ix_sitehost_domains_project_id', ['project_id'], unique=False)
    _index('sitehost_domains', 'ix_sitehost_domains_status', ['status'], unique=False)

    _create_table('sitehost_env_vars',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('env', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('value_enc', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('secret', sa.Boolean(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('owner_uid', 'project_id', 'env', 'key', name='uq_sitehost_env_key')
    )
    _index('sitehost_env_vars', 'ix_sitehost_env_vars_owner_uid', ['owner_uid'], unique=False)
    _index('sitehost_env_vars', 'ix_sitehost_env_vars_project_id', ['project_id'], unique=False)

    _create_table('sitehost_git_links',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('repo', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('subdir', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('production_branch', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('preview_branches', sa.Boolean(), nullable=False),
    sa.Column('account_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('hook_secret_enc', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('last_commit', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('owner_uid', 'project_id', name='uq_sitehost_git_project')
    )
    _index('sitehost_git_links', 'ix_sitehost_git_links_owner_uid', ['owner_uid'], unique=False)
    _index('sitehost_git_links', 'ix_sitehost_git_links_project_id', ['project_id'], unique=False)

    _create_table('sitehost_health_checks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('target_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('ok', sa.Boolean(), nullable=False),
    sa.Column('status_code', sa.Integer(), nullable=True),
    sa.Column('ms', sa.Integer(), nullable=False),
    sa.Column('error', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('checked_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('sitehost_health_checks', 'ix_sitehost_health_checks_checked_at', ['checked_at'], unique=False)
    _index('sitehost_health_checks', 'ix_sitehost_health_checks_target_id', ['target_id'], unique=False)

    _create_table('sitehost_logs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('deployment_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('seq', sa.Integer(), nullable=False),
    sa.Column('ts', sa.DateTime(), nullable=False),
    sa.Column('stream', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('line', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('deployment_id', 'seq', name='uq_sitehost_log_seq')
    )
    _index('sitehost_logs', 'ix_sitehost_logs_deployment_id', ['deployment_id'], unique=False)
    _index('sitehost_logs', 'ix_sitehost_logs_seq', ['seq'], unique=False)

    _create_table('sitehost_project_settings',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('root_dir', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('install_command', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('build_command', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('output_dir', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('owner_uid', 'project_id', name='uq_sitehost_settings_project')
    )
    _index('sitehost_project_settings', 'ix_sitehost_project_settings_owner_uid', ['owner_uid'], unique=False)
    _index('sitehost_project_settings', 'ix_sitehost_project_settings_project_id', ['project_id'], unique=False)

    _create_table('sitehost_provider_accounts',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('provider', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('label', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('token_enc', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    _index('sitehost_provider_accounts', 'ix_sitehost_provider_accounts_owner_uid', ['owner_uid'], unique=False)

    _create_table('sitehost_targets',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('owner_uid', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('project_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('env', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('slug', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('active_deployment_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('project_id', 'env', name='uq_sitehost_target_project_env')
    )
    _index('sitehost_targets', 'ix_sitehost_targets_active_deployment_id', ['active_deployment_id'], unique=False)
    _index('sitehost_targets', 'ix_sitehost_targets_owner_uid', ['owner_uid'], unique=False)
    _index('sitehost_targets', 'ix_sitehost_targets_project_id', ['project_id'], unique=False)
    _index('sitehost_targets', 'ix_sitehost_targets_slug', ['slug'], unique=True)

    _create_table('sitehost_usage',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('target_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('day', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('requests', sa.Integer(), nullable=False),
    sa.Column('bytes', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('target_id', 'day', name='uq_sitehost_usage_day')
    )
    _index('sitehost_usage', 'ix_sitehost_usage_day', ['day'], unique=False)
    _index('sitehost_usage', 'ix_sitehost_usage_target_id', ['target_id'], unique=False)

    _create_table('user',
    sa.Column('uid', sa.Uuid(), nullable=False),
    sa.Column('fullname', sqlmodel.sql.sqltypes.AutoString(length=128), nullable=False),
    sa.Column('email', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('password', sqlmodel.sql.sqltypes.AutoString(length=128), nullable=False),
    sa.Column('credits', sa.Integer(), nullable=False),
    sa.Column('verification_code', sqlmodel.sql.sqltypes.AutoString(length=6), nullable=True),
    sa.Column('code_expires_at', sa.DateTime(), nullable=True),
    sa.Column('twoFA_secret', sqlmodel.sql.sqltypes.AutoString(length=32), nullable=True),
    sa.Column('is_2FA_enabled', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('email'),
    sa.UniqueConstraint('uid')
    )
    _create_table('deploy_build_profiles',
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('config', sa.JSON(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('application_id')
    )
    _create_table('deploy_dns_changes',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('domain_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('connection_version', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('zone_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('zone_name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('records', sa.JSON(), nullable=True),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('diagnostic', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('approved_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    _index('deploy_dns_changes', 'ix_deploy_dns_changes_application_id', ['application_id'], unique=False)

    _create_table('deploy_dns_connections',
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('provider', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('ciphertext', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('version', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('application_id')
    )
    _create_table('deploy_domains',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('hostname', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('token', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('certificate_status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('certificate_expires_at', sa.DateTime(), nullable=True),
    sa.Column('checked_at', sa.DateTime(), nullable=True),
    sa.Column('diagnostic', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('hostname')
    )
    _index('deploy_domains', 'ix_deploy_domains_application_id', ['application_id'], unique=False)

    _create_table('deploy_environments',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('active_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('previous_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('application_id', 'name')
    )
    _index('deploy_environments', 'ix_deploy_environments_application_id', ['application_id'], unique=False)

    _create_table('deploy_releases',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('environment', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('request_key', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('request_hash', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('source_hash', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('revision', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('source', sa.JSON(), nullable=True),
    sa.Column('config', sa.JSON(), nullable=True),
    sa.Column('secrets', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('framework', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('artifact', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('runtime_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('url', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('error_code', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('error', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('rollback_of', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
    sa.Column('operation', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('cancel_requested', sa.Boolean(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('started_at', sa.DateTime(), nullable=True),
    sa.Column('finished_at', sa.DateTime(), nullable=True),
    sa.Column('expires_at', sa.DateTime(), nullable=True),
    sa.Column('health', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('health_failures', sa.Integer(), nullable=False),
    sa.Column('checked_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('application_id', 'request_key')
    )
    _index('deploy_releases', 'ix_deploy_releases_application_id', ['application_id'], unique=False)
    _index('deploy_releases', 'ix_deploy_releases_created_at', ['created_at'], unique=False)
    _index('deploy_releases', 'ix_deploy_releases_environment', ['environment'], unique=False)
    _index('deploy_releases', 'ix_deploy_releases_status', ['status'], unique=False)

    _create_table('deploy_secrets',
    sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('application_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('environment', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('ciphertext', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['application_id'], ['deploy_applications.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('application_id', 'environment', 'name')
    )
    _index('deploy_secrets', 'ix_deploy_secrets_application_id', ['application_id'], unique=False)

    _create_table('prompts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('owner', sa.Uuid(), nullable=False),
    sa.Column('prompt', sqlmodel.sql.sqltypes.AutoString(length=512), nullable=False),
    sa.ForeignKeyConstraint(['owner'], ['user.uid'], ),
    sa.PrimaryKeyConstraint('id')
    )
    _create_table('token',
    sa.Column('uid', sa.Uuid(), nullable=False),
    sa.Column('owner', sa.Uuid(), nullable=False),
    sa.Column('access_token', sqlmodel.sql.sqltypes.AutoString(length=512), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('expires_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['owner'], ['user.uid'], ),
    sa.PrimaryKeyConstraint('uid')
    )
    _create_table('deploy_logs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('deployment_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('stage', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('message', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.ForeignKeyConstraint(['deployment_id'], ['deploy_releases.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    _index('deploy_logs', 'ix_deploy_logs_deployment_id', ['deployment_id'], unique=False)

    _create_table('deploy_runtime_samples',
    sa.Column('deployment_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('checked_at', sa.DateTime(), nullable=False),
    sa.Column('metrics', sa.JSON(), nullable=True),
    sa.Column('logs', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.ForeignKeyConstraint(['deployment_id'], ['deploy_releases.id'], ),
    sa.PrimaryKeyConstraint('deployment_id')
    )


def downgrade() -> None:
    op.drop_table('deploy_runtime_samples')
    with op.batch_alter_table('deploy_logs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_logs_deployment_id'))

    op.drop_table('deploy_logs')
    op.drop_table('token')
    op.drop_table('prompts')
    with op.batch_alter_table('deploy_secrets', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_secrets_application_id'))

    op.drop_table('deploy_secrets')
    with op.batch_alter_table('deploy_releases', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_releases_status'))
        batch_op.drop_index(batch_op.f('ix_deploy_releases_environment'))
        batch_op.drop_index(batch_op.f('ix_deploy_releases_created_at'))
        batch_op.drop_index(batch_op.f('ix_deploy_releases_application_id'))

    op.drop_table('deploy_releases')
    with op.batch_alter_table('deploy_environments', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_environments_application_id'))

    op.drop_table('deploy_environments')
    with op.batch_alter_table('deploy_domains', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_domains_application_id'))

    op.drop_table('deploy_domains')
    op.drop_table('deploy_dns_connections')
    with op.batch_alter_table('deploy_dns_changes', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_dns_changes_application_id'))

    op.drop_table('deploy_dns_changes')
    op.drop_table('deploy_build_profiles')
    op.drop_table('user')
    with op.batch_alter_table('sitehost_usage', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_usage_target_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_usage_day'))

    op.drop_table('sitehost_usage')
    with op.batch_alter_table('sitehost_targets', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_targets_slug'))
        batch_op.drop_index(batch_op.f('ix_sitehost_targets_project_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_targets_owner_uid'))
        batch_op.drop_index(batch_op.f('ix_sitehost_targets_active_deployment_id'))

    op.drop_table('sitehost_targets')
    with op.batch_alter_table('sitehost_provider_accounts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_provider_accounts_owner_uid'))

    op.drop_table('sitehost_provider_accounts')
    with op.batch_alter_table('sitehost_project_settings', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_project_settings_project_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_project_settings_owner_uid'))

    op.drop_table('sitehost_project_settings')
    with op.batch_alter_table('sitehost_logs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_logs_seq'))
        batch_op.drop_index(batch_op.f('ix_sitehost_logs_deployment_id'))

    op.drop_table('sitehost_logs')
    with op.batch_alter_table('sitehost_health_checks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_health_checks_target_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_health_checks_checked_at'))

    op.drop_table('sitehost_health_checks')
    with op.batch_alter_table('sitehost_git_links', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_git_links_project_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_git_links_owner_uid'))

    op.drop_table('sitehost_git_links')
    with op.batch_alter_table('sitehost_env_vars', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_env_vars_project_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_env_vars_owner_uid'))

    op.drop_table('sitehost_env_vars')
    with op.batch_alter_table('sitehost_domains', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_domains_status'))
        batch_op.drop_index(batch_op.f('ix_sitehost_domains_project_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_domains_owner_uid'))
        batch_op.drop_index(batch_op.f('ix_sitehost_domains_hostname'))

    op.drop_table('sitehost_domains')
    with op.batch_alter_table('sitehost_deployments', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_target_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_status'))
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_project_id'))
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_owner_uid'))
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_lease_owner'))
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_idempotency_key'))
        batch_op.drop_index(batch_op.f('ix_sitehost_deployments_created_at'))

    op.drop_table('sitehost_deployments')
    op.drop_table('pricing_inquiries')
    with op.batch_alter_table('password_resets', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_password_resets_token_hash'))
        batch_op.drop_index(batch_op.f('ix_password_resets_email'))

    op.drop_table('password_resets')
    with op.batch_alter_table('maint_usage', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_usage_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_usage_minute'))

    op.drop_table('maint_usage')
    with op.batch_alter_table('maint_tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_tasks_status'))
        batch_op.drop_index(batch_op.f('ix_maint_tasks_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_tasks_incident_id'))
        batch_op.drop_index(batch_op.f('ix_maint_tasks_created_at'))

    op.drop_table('maint_tasks')
    with op.batch_alter_table('maint_task_messages', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_task_messages_task_id'))
        batch_op.drop_index(batch_op.f('ix_maint_task_messages_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_task_messages_at'))

    op.drop_table('maint_task_messages')
    with op.batch_alter_table('maint_signals', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_signals_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_signals_last_seen'))

    op.drop_table('maint_signals')
    with op.batch_alter_table('maint_seo_schedules', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_seo_schedules_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_seo_schedules_next_run_at'))

    op.drop_table('maint_seo_schedules')
    with op.batch_alter_table('maint_seo_pages', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_seo_pages_audit_id'))

    op.drop_table('maint_seo_pages')
    with op.batch_alter_table('maint_seo_findings', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_seo_findings_status'))
        batch_op.drop_index(batch_op.f('ix_maint_seo_findings_project_id'))

    op.drop_table('maint_seo_findings')
    op.drop_table('maint_seo_configs')
    with op.batch_alter_table('maint_seo_audits', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_seo_audits_status'))
        batch_op.drop_index(batch_op.f('ix_maint_seo_audits_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_seo_audits_created_at'))

    op.drop_table('maint_seo_audits')
    with op.batch_alter_table('maint_repairs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_repairs_status'))
        batch_op.drop_index(batch_op.f('ix_maint_repairs_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_repairs_incident_id'))

    op.drop_table('maint_repairs')
    with op.batch_alter_table('maint_projects', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_projects_site_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_projects_owner_uid'))
        batch_op.drop_index(batch_op.f('ix_maint_projects_ingest_key'))

    op.drop_table('maint_projects')
    op.drop_table('maint_prefs')
    with op.batch_alter_table('maint_notices', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_notices_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_notices_incident_id'))
        batch_op.drop_index(batch_op.f('ix_maint_notices_at'))

    op.drop_table('maint_notices')
    with op.batch_alter_table('maint_members', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_members_uid'))
        batch_op.drop_index(batch_op.f('ix_maint_members_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_members_email'))

    op.drop_table('maint_members')
    with op.batch_alter_table('maint_incidents', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_incidents_status'))
        batch_op.drop_index(batch_op.f('ix_maint_incidents_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_incidents_dedupe_key'))
        batch_op.drop_index(batch_op.f('ix_maint_incidents_component_id'))

    op.drop_table('maint_incidents')
    with op.batch_alter_table('maint_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_events_incident_id'))
        batch_op.drop_index(batch_op.f('ix_maint_events_at'))

    op.drop_table('maint_events')
    with op.batch_alter_table('maint_components', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_components_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_components_next_run_at'))

    op.drop_table('maint_components')
    with op.batch_alter_table('maint_checks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_checks_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_checks_component_id'))
        batch_op.drop_index(batch_op.f('ix_maint_checks_checked_at'))

    op.drop_table('maint_checks')
    with op.batch_alter_table('maint_channels', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_channels_project_id'))

    op.drop_table('maint_channels')
    with op.batch_alter_table('maint_analyses', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_analyses_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_analyses_created_at'))

    op.drop_table('maint_analyses')
    with op.batch_alter_table('maint_activity', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_maint_activity_project_id'))
        batch_op.drop_index(batch_op.f('ix_maint_activity_at'))

    op.drop_table('maint_activity')
    with op.batch_alter_table('generation_tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_generation_tasks_user_id'))
        batch_op.drop_index(batch_op.f('ix_generation_tasks_status'))
        batch_op.drop_index(batch_op.f('ix_generation_tasks_project_id'))

    op.drop_table('generation_tasks')
    with op.batch_alter_table('escalation_tickets', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_escalation_tickets_task_id'))
        batch_op.drop_index(batch_op.f('ix_escalation_tickets_project_id'))

    op.drop_table('escalation_tickets')
    op.drop_table('deploy_worker')
    with op.batch_alter_table('deploy_audit', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_audit_application_id'))

    op.drop_table('deploy_audit')
    with op.batch_alter_table('deploy_applications', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_deploy_applications_owner_id'))

    op.drop_table('deploy_applications')
    with op.batch_alter_table('catalog_templates', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_catalog_templates_tier'))
        batch_op.drop_index(batch_op.f('ix_catalog_templates_style'))
        batch_op.drop_index(batch_op.f('ix_catalog_templates_category'))
        batch_op.drop_index(batch_op.f('ix_catalog_templates_added_at'))

    op.drop_table('catalog_templates')
    with op.batch_alter_table('catalog_favorites', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_catalog_favorites_user_id'))

    op.drop_table('catalog_favorites')
    with op.batch_alter_table('catalog_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_catalog_events_user_id'))
        batch_op.drop_index(batch_op.f('ix_catalog_events_kind'))
        batch_op.drop_index(batch_op.f('ix_catalog_events_item_id'))
        batch_op.drop_index(batch_op.f('ix_catalog_events_at'))
        batch_op.drop_index(batch_op.f('ix_catalog_events_action'))

    op.drop_table('catalog_events')
    with op.batch_alter_table('catalog_assets', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_catalog_assets_tier'))
        batch_op.drop_index(batch_op.f('ix_catalog_assets_style'))
        batch_op.drop_index(batch_op.f('ix_catalog_assets_kind'))
        batch_op.drop_index(batch_op.f('ix_catalog_assets_collection'))
        batch_op.drop_index(batch_op.f('ix_catalog_assets_category'))
        batch_op.drop_index(batch_op.f('ix_catalog_assets_added_at'))

    op.drop_table('catalog_assets')
    op.drop_table('canvasroom')
    with op.batch_alter_table('boss_stage_gates', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_boss_stage_gates_status'))
        batch_op.drop_index(batch_op.f('ix_boss_stage_gates_stage'))
        batch_op.drop_index(batch_op.f('ix_boss_stage_gates_run_id'))

    op.drop_table('boss_stage_gates')
    with op.batch_alter_table('boss_runs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_boss_runs_user_id'))
        batch_op.drop_index(batch_op.f('ix_boss_runs_status'))
        batch_op.drop_index(batch_op.f('ix_boss_runs_project_id'))
        batch_op.drop_index(batch_op.f('ix_boss_runs_created_at'))

    op.drop_table('boss_runs')
    with op.batch_alter_table('boss_reviews', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_boss_reviews_stage'))
        batch_op.drop_index(batch_op.f('ix_boss_reviews_run_id'))
        batch_op.drop_index(batch_op.f('ix_boss_reviews_at'))

    op.drop_table('boss_reviews')
    with op.batch_alter_table('boss_messages', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_boss_messages_run_id'))
        batch_op.drop_index(batch_op.f('ix_boss_messages_dedupe_key'))
        batch_op.drop_index(batch_op.f('ix_boss_messages_at'))

    op.drop_table('boss_messages')
    with op.batch_alter_table('boss_artifacts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_boss_artifacts_run_id'))

    op.drop_table('boss_artifacts')
    with op.batch_alter_table('billing_usage_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_usage_events_user_id'))
        batch_op.drop_index(batch_op.f('ix_billing_usage_events_at'))

    op.drop_table('billing_usage_events')
    with op.batch_alter_table('billing_provider_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_provider_events_order_id'))

    op.drop_table('billing_provider_events')
    with op.batch_alter_table('billing_plan_terms', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_plan_terms_user_id'))
        batch_op.drop_index(batch_op.f('ix_billing_plan_terms_order_id'))

    op.drop_table('billing_plan_terms')
    with op.batch_alter_table('billing_orders', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_orders_user_id'))
        batch_op.drop_index(batch_op.f('ix_billing_orders_cart_key'))

    op.drop_table('billing_orders')
    with op.batch_alter_table('billing_entitlement_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_entitlement_events_user_id'))
        batch_op.drop_index(batch_op.f('ix_billing_entitlement_events_at'))

    op.drop_table('billing_entitlement_events')
    with op.batch_alter_table('billing_credit_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_credit_events_user_id'))
        batch_op.drop_index(batch_op.f('ix_billing_credit_events_at'))

    op.drop_table('billing_credit_events')
    with op.batch_alter_table('billing_addon_subscriptions', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_billing_addon_subscriptions_user_id'))

    op.drop_table('billing_addon_subscriptions')
    op.drop_table('billing_accounts')
    with op.batch_alter_table('audit_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_audit_events_task_id'))
        batch_op.drop_index(batch_op.f('ix_audit_events_sequence'))
        batch_op.drop_index(batch_op.f('ix_audit_events_project_id'))
        batch_op.drop_index(batch_op.f('ix_audit_events_event_type'))
        batch_op.drop_index(batch_op.f('ix_audit_events_created_at'))

    op.drop_table('audit_events')
