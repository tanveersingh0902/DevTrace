"""Phase 9.6: every registered route is swept for authentication and project isolation."""
import re
from uuid import uuid4

import pytest
from test_jobs import env  # noqa: F401  (pytest fixture)

# Endpoints that are intentionally reachable without a bearer token.
PUBLIC = {"/health", "/ready", "/metrics", "/api/v1", "/api/v1/auth/register", "/api/v1/auth/login",
          "/api/v1/auth/refresh", "/api/v1/auth/logout"}
VALUES = {"path": "src/a.ts", "side": "callers", "collection": "nodes"}


def concrete(path, project_id):
    def fill(match):
        name = match.group(1).split(":")[0]
        if name == "project_id":
            return project_id
        return VALUES.get(name, uuid4().hex if name.endswith(("node_id", "edge_id", "stable_id")) else str(uuid4()))
    return re.sub(r"\{([^}]+)\}", fill, path)


def routes(app):
    """The generated OpenAPI document is the public, version-stable route inventory."""
    for path, operations in app.openapi()["paths"].items():
        for method in sorted(operations):
            yield method.upper(), path


@pytest.mark.postgres
def test_no_route_succeeds_without_authentication_or_membership(env):  # noqa: F811
    app = env.api.app
    project_id = env.project.rsplit("/", 1)[-1]
    swept = []
    for method, template in routes(app):
        if template in PUBLIC:
            continue
        url = concrete(template, project_id)
        anonymous = env.api.request(method, url, json={}, headers={"X-CSRF-Protection": "1"})
        assert anonymous.status_code in {401, 403, 404, 405, 422}, (method, template, anonymous.status_code)
        if "{project_id}" in template:
            outsider = env.api.request(method, url, json={}, headers=env.headers["outside"] | {"X-CSRF-Protection": "1"})
            assert outsider.status_code in {403, 404, 405, 422, 429}, (method, template, outsider.status_code)
            assert outsider.status_code < 500
        swept.append((method, template))
    assert len(swept) >= 60, f"route sweep unexpectedly small: {len(swept)}"


@pytest.mark.postgres
def test_responses_never_echo_bearer_tokens_or_internal_errors(env):  # noqa: F811
    token = env.headers["VIEWER"]["Authorization"].split(" ", 1)[1]
    response = env.api.get(env.project + "/analysis-runs/not-a-uuid", headers=env.headers["VIEWER"])
    assert response.status_code == 422 and token not in response.text
    assert "Invalid value." in response.text and "not-a-uuid" not in response.text
    assert response.headers["x-request-id"]
