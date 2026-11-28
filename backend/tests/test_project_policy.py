import pytest

from app.models.project import Role
from app.services.projects import can_manage_role


@pytest.mark.parametrize("actor,allowed", [
    (Role.OWNER, {Role.ADMIN, Role.MEMBER, Role.VIEWER}),
    (Role.ADMIN, {Role.MEMBER, Role.VIEWER}),
    (Role.MEMBER, set()),
    (Role.VIEWER, set()),
])
def test_manageable_roles(actor, allowed):
    assert {role for role in Role if can_manage_role(actor, role)} == allowed
