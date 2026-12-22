"""permissions unique method path

Revision ID: b7c1d2e3f4a5
Revises: 660841588151
Create Date: 2026-12-21 22:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b7c1d2e3f4a5'
down_revision: Union[str, Sequence[str], None] = '660841588151'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema: уникальность пары (method, path) в каталоге permissions."""
    # ── 1. Подчищаем возможные дубли: оставляем строку с минимальным id ──
    # (нужно, чтобы можно было создать уникальное ограничение)
    op.execute(
        """
        DELETE FROM permissions p
        USING permissions p2
        WHERE p.method = p2.method
          AND p.path = p2.path
          AND p.id > p2.id
        """
    )

    # ── 2. Уникальность пары (method, path): один эндпоинт = одна строка ──
    op.create_unique_constraint(
        'uq_permissions_method_path',
        'permissions',
        ['method', 'path'],
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('uq_permissions_method_path', 'permissions', type_='unique')
