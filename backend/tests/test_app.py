from fastapi.testclient import TestClient

from app.main import app

CONTRACT_PATHS = {
    "/v1/networth",
    "/v1/networth/trend",
    "/v1/networth/trend/categories",
    "/v1/instruments/{uid}/prices",
    "/v1/holdings/{uid}/value",
    "/v1/analytics/series",
    "/v1/ingest/runs",
    "/v1/networth/allocation",
    "/v1/networth/attention",
    "/v1/holdings",
    "/v1/brokers/rollup",
    "/v1/brokers/split-positions",
    "/v1/brokers/reconciliation",
    "/v1/accounts",
    "/v1/balances/history",
    "/v1/deposits",
    "/v1/bonds",
    "/v1/ppf",
    "/v1/mutual-funds",
    "/v1/other-assets",
    "/v1/physical-assets",
    "/v1/policies",
    "/v1/credit-cards",
    "/v1/transactions",
    "/v1/calendar",
    "/v1/schedules",
    "/v1/schedules/payments",
    "/v1/income/log",
    "/v1/income/summary",
    "/v1/tax/sources",
    "/v1/tax/advance",
    "/v1/tax/foreign-assets",
    "/v1/tax/documents",
    "/v1/providers/health",
    "/v1/fx/rates",
    "/v1/import/{mapper}",
    "/v1/stream/prices",
    "/v1/auth/login",
    "/v1/auth/refresh",
    "/v1/auth/logout",
}


def test_health_and_openapi_contract() -> None:
    with TestClient(app) as client:
        health = client.get("/health", headers={"x-request-id": "test-request"})
        assert health.json() == {"status": "ok"}
        assert health.headers["x-request-id"] == "test-request"
        paths = set(client.get("/openapi.json").json()["paths"])
    assert CONTRACT_PATHS <= paths
