from fastapi.testclient import TestClient
from sqlalchemy import select

from app.auth.passwords import legacy_hash
from app.main import Settings, create_app
from app.models import Point, StatusEvent, database
from app.simulation import tick

ORIGIN = {"Origin": "http://127.0.0.1:5173"}
TEST_PASSWORD = "operator-demo-test-only"


def local_app(tmp_path):
    url = f"sqlite:///{(tmp_path / 'test.sqlite3').as_posix()}"
    return url, create_app(Settings(database_url=url, tick_seconds=0,
                                    operator_hash=legacy_hash(TEST_PASSWORD, b"test fixture salt")))


def test_discovery_seed_and_event_delivery(tmp_path):
    url, app = local_app(tmp_path)
    with TestClient(app) as client:
        assert client.get("/api/v1/health").json()["ok"] is True
        snapshot = client.get("/api/v1/stations").json()
        assert snapshot["simulated"] is True
        assert len(snapshot["stations"]) == 20
        assert sum(len(row["points"]) for row in snapshot["stations"]) == 80
        assert len({row["operator"] for row in snapshot["stations"]}) == 4
        assert client.get("/api/v1/stations/EV-001").json() == snapshot["stations"][0]
        assert client.get("/api/v1/stations/missing").status_code == 404

        with client.websocket_connect("/api/v1/stream", headers=ORIGIN) as stream:
            assert stream.receive_json()["sequence"] == 0
            assert client.post("/api/v1/auth/operator", headers=ORIGIN, json={"password": TEST_PASSWORD}).is_success
            response = client.patch("/api/v1/operator/points/EV-001-1", headers=ORIGIN, json={"status": "charging"})
            assert response.json()["status"] == "charging"
            updated = stream.receive_json()
            for _ in range(3):
                if updated["sequence"] != 0:
                    break
                updated = stream.receive_json()
            assert updated["sequence"] == 1
            assert updated["stations"][0]["points"][0]["status"] == "charging"

        with client.websocket_connect("/api/v1/stream", headers=ORIGIN) as reconnected:
            assert reconnected.receive_json()["sequence"] == 1
    engine, sessions = database(url)
    with sessions.begin() as session:
        assert session.scalar(select(StatusEvent)).source == "operator"
        tick(session, 42)
    with sessions() as session:
        records = session.scalars(select(StatusEvent).order_by(StatusEvent.id)).all()
        assert [record.source for record in records] == ["operator", "simulation"]
        assert session.get(Point, records[-1].point_id).status == records[-1].status
    engine.dispose()


def test_operator_boundaries(tmp_path):
    _, app = local_app(tmp_path)
    path = "/api/v1/operator/points/EV-001-1"
    with TestClient(app) as client:
        assert client.get("/api/v1/operator/stations").status_code == 401
        assert client.patch(path, headers=ORIGIN, json={"status": "faulted"}).status_code == 401
        assert client.post("/api/v1/auth/operator", json={"password": TEST_PASSWORD}).status_code == 403
        invalid = client.post("/api/v1/auth/operator", headers=ORIGIN, json={"password": "short-private"[:-2]})
        assert invalid.status_code == 422
        assert "short-private"[:-2] not in invalid.text

        signed_in = client.post("/api/v1/auth/operator", headers=ORIGIN, json={"password": TEST_PASSWORD})
        assert signed_in.status_code == 200
        assert "HttpOnly" in signed_in.headers["set-cookie"]
        assert "SameSite=strict" in signed_in.headers["set-cookie"]
        assert {entry["operator"] for entry in client.get("/api/v1/operator/stations").json()["stations"]} == {"VoltGrid"}
        assert client.patch("/api/v1/operator/points/EV-002-1", headers=ORIGIN, json={"status": "available"}).status_code == 404
        assert client.patch(path, headers={"Origin": "https://other.example"}, json={"status": "faulted"}).status_code == 403
        assert client.patch(path, headers=ORIGIN, json={"status": "unknown"}).status_code == 422
        assert client.patch(path, headers=ORIGIN, json={"status": "charging"}).status_code == 200
        assert client.patch(path, headers=ORIGIN, json={"status": "reserved"}).status_code == 409
        assert client.delete("/api/v1/auth/operator", headers=ORIGIN).status_code == 204
        assert client.get("/api/v1/operator/stations").status_code == 401
