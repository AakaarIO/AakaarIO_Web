"""baseline schema — the tables as they existed before migrations were introduced.

Existing databases created by SQLModel.metadata.create_all are stamped at this
revision (see app/core/migrate.py) instead of re-creating the tables.

Revision ID: 0001
Revises: 
Create Date: 2026-10-11 22:56:04.462160
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0001'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Idempotent: databases built by the old create_all() may already hold some
    # (not necessarily all) of these tables. Create only what is missing.
    existing = set(sa.inspect(op.get_bind()).get_table_names())

    if 'audit_events' not in existing:
        op.create_table('audit_events',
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
        with op.batch_alter_table('audit_events', schema=None) as batch_op:
            batch_op.create_index(batch_op.f('ix_audit_events_created_at'), ['created_at'], unique=False)
            batch_op.create_index(batch_op.f('ix_audit_events_event_type'), ['event_type'], unique=False)
            batch_op.create_index(batch_op.f('ix_audit_events_project_id'), ['project_id'], unique=False)
            batch_op.create_index(batch_op.f('ix_audit_events_sequence'), ['sequence'], unique=False)
            batch_op.create_index(batch_op.f('ix_audit_events_task_id'), ['task_id'], unique=False)

    if 'canvasroom' not in existing:
        op.create_table('canvasroom',
        sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id')
        )

    if 'escalation_tickets' not in existing:
        op.create_table('escalation_tickets',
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
        with op.batch_alter_table('escalation_tickets', schema=None) as batch_op:
            batch_op.create_index(batch_op.f('ix_escalation_tickets_project_id'), ['project_id'], unique=False)
            batch_op.create_index(batch_op.f('ix_escalation_tickets_task_id'), ['task_id'], unique=False)

    if 'generation_tasks' not in existing:
        op.create_table('generation_tasks',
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
        with op.batch_alter_table('generation_tasks', schema=None) as batch_op:
            batch_op.create_index(batch_op.f('ix_generation_tasks_project_id'), ['project_id'], unique=False)
            batch_op.create_index(batch_op.f('ix_generation_tasks_status'), ['status'], unique=False)
            batch_op.create_index(batch_op.f('ix_generation_tasks_user_id'), ['user_id'], unique=False)

    if 'user' not in existing:
        op.create_table('user',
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

    if 'prompts' not in existing:
        op.create_table('prompts',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('owner', sa.Uuid(), nullable=False),
        sa.Column('prompt', sqlmodel.sql.sqltypes.AutoString(length=512), nullable=False),
        sa.ForeignKeyConstraint(['owner'], ['user.uid'], ),
        sa.PrimaryKeyConstraint('id')
        )

    if 'token' not in existing:
        op.create_table('token',
        sa.Column('uid', sa.Uuid(), nullable=False),
        sa.Column('owner', sa.Uuid(), nullable=False),
        sa.Column('access_token', sqlmodel.sql.sqltypes.AutoString(length=512), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['owner'], ['user.uid'], ),
        sa.PrimaryKeyConstraint('uid'),
        sa.UniqueConstraint('uid')
        )


def downgrade() -> None:
    # ### commands auto generated by Alembic - please adjust! ###
    op.drop_table('token')
    op.drop_table('prompts')
    op.drop_table('user')
    with op.batch_alter_table('generation_tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_generation_tasks_user_id'))
        batch_op.drop_index(batch_op.f('ix_generation_tasks_status'))
        batch_op.drop_index(batch_op.f('ix_generation_tasks_project_id'))

    op.drop_table('generation_tasks')
    with op.batch_alter_table('escalation_tickets', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_escalation_tickets_task_id'))
        batch_op.drop_index(batch_op.f('ix_escalation_tickets_project_id'))

    op.drop_table('escalation_tickets')
    op.drop_table('canvasroom')
    with op.batch_alter_table('audit_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_audit_events_task_id'))
        batch_op.drop_index(batch_op.f('ix_audit_events_sequence'))
        batch_op.drop_index(batch_op.f('ix_audit_events_project_id'))
        batch_op.drop_index(batch_op.f('ix_audit_events_event_type'))
        batch_op.drop_index(batch_op.f('ix_audit_events_created_at'))

    op.drop_table('audit_events')
    # ### end Alembic commands ###
