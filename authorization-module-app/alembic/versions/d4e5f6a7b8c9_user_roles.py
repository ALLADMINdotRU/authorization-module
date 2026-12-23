"""user roles (роли на пользователе вместо групп)

Revision ID: d4e5f6a7b8c9
Revises: b7c1d2e3f4a5
Create Date: 2026-12-23 00:00:00.000000

Роли переезжают с групп на пользователей:
- создаётся user_roles(user_id, role_id);
- роли, полученные через группы (user_groups + group_roles), переносятся
  пользователям напрямую;
- group_roles удаляется;
- встроенная группа admins удаляется (роль admin теперь назначается
  пользователю напрямую); группа users остаётся — все новые пользователи
  попадают в неё по умолчанию.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, Sequence[str], None] = 'b7c1d2e3f4a5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema: роли на пользователе (user_roles)."""
    # ── 1. Новая таблица user_roles ──
    op.create_table(
        'user_roles',
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('role_id', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.ForeignKeyConstraint(['role_id'], ['roles.id'], ),
        sa.PrimaryKeyConstraint('user_id', 'role_id'),
    )

    # ── 2. Перенос данных: роли через группы → напрямую пользователю ──
    op.execute(
        """
        INSERT INTO user_roles (user_id, role_id)
        SELECT DISTINCT ug.user_id, gr.role_id
        FROM user_groups ug
        JOIN group_roles gr ON gr.group_id = ug.group_id
        ON CONFLICT DO NOTHING
        """
    )

    # ── 3. Групповые роли больше не нужны ──
    op.drop_table('group_roles')

    # ── 4. Встроенная группа admins больше не нужна (роль admin — на пользователе);
    #       группа users остаётся (все пользователи) ──
    op.execute(
        """
        DELETE FROM user_groups
        WHERE group_id IN (
            SELECT id FROM groups WHERE name = 'admins' AND is_builtin
        )
        """
    )
    op.execute("DELETE FROM groups WHERE name = 'admins' AND is_builtin")


def downgrade() -> None:
    """Downgrade schema: вернуть роли на группах."""
    # ── 1. Вернуть таблицу group_roles ──
    op.create_table(
        'group_roles',
        sa.Column('group_id', sa.Integer(), nullable=False),
        sa.Column('role_id', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['group_id'], ['groups.id'], ),
        sa.ForeignKeyConstraint(['role_id'], ['roles.id'], ),
        sa.PrimaryKeyConstraint('group_id', 'role_id'),
    )

    # ── 2. Восстановить встроенную группу admins и связать её с ролью admin ──
    op.execute(
        """
        INSERT INTO groups (name, description, is_builtin)
        SELECT 'admins', 'Администраторы системы', TRUE
        WHERE NOT EXISTS (SELECT 1 FROM groups WHERE name = 'admins')
        """
    )
    op.execute(
        """
        INSERT INTO group_roles (group_id, role_id)
        SELECT g.id, r.id
        FROM groups g
        JOIN roles r ON r.name = 'admin'
        WHERE g.name = 'admins'
        ON CONFLICT DO NOTHING
        """
    )
    op.execute(
        """
        INSERT INTO group_roles (group_id, role_id)
        SELECT g.id, r.id
        FROM groups g
        JOIN roles r ON r.name = 'user'
        WHERE g.name = 'users'
        ON CONFLICT DO NOTHING
        """
    )

    # ── 3. Вернуть членство в admins тем, у кого была роль admin ──
    op.execute(
        """
        INSERT INTO user_groups (user_id, group_id)
        SELECT DISTINCT ur.user_id, g.id
        FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id AND r.name = 'admin'
        JOIN groups g ON g.name = 'admins'
        ON CONFLICT DO NOTHING
        """
    )

    # ── 4. Удалить user_roles ──
    op.drop_table('user_roles')
