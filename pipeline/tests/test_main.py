import shutil

import pytest
from conftest import ALL_RULES, SAMPLE_NAMES, SAMPLES
from fastapi.testclient import TestClient

from app import main
from app.exporting import EXPORTERS

FILTERS = {"from": "", "branch": "", "category": "", "channel": ""}


@pytest.fixture(scope="module")
def client(tmp_path_factory) -> TestClient:
    main.STORAGE = tmp_path_factory.mktemp("storage").resolve()
    for index, name in enumerate(SAMPLE_NAMES):
        shutil.copy(SAMPLES / name, main.STORAGE / f"upload{index}")
    return TestClient(main.app)


@pytest.fixture(scope="module")
def job(client) -> dict:
    files = []
    for index, name in enumerate(SAMPLE_NAMES):
        table = client.post("/inspect", json={"key": f"upload{index}", "name": name}).json()
        files.append(
            {
                "key": f"upload{index}",
                "name": name,
                "branch": table["branch"],
                "columnMap": table["columnMap"],
            }
        )
    body = {"files": files, "rules": ALL_RULES, "output": "results/job.parquet"}
    response = client.post("/clean", json=body)
    assert response.status_code == 200
    return response.json()


def test_inspect_describes_a_file(client):
    response = client.post("/inspect", json={"key": "upload1", "name": SAMPLE_NAMES[1]})
    table = response.json()
    assert (table["kind"], table["branch"], table["junkRows"]) == ("xls", "TP.HCM", 3)
    assert len(table["preview"]) == 12
    assert table["columnMap"]["order_id"] == 0


def test_clean_saves_a_result_and_sums_it_up(client, job):
    assert (job["rawRows"], job["cleanRows"], job["revenue"]) == (2872, 2717, 36340216000)
    assert (main.STORAGE / "results" / "job.parquet").exists()


def test_search_ignores_accents_and_counts_all_matches(client, job):
    body = {"key": "results/job.parquet", "q": " CHUOT khong ", "limit": 5}
    found = client.post("/rows", json=body).json()
    assert found["total"] > 5
    assert {row["product"] for row in found["rows"]} == {"Chuột không dây"}
    assert len(found["rows"]) == 5


def test_analysis_takes_filters(client, job):
    body = {"key": "results/job.parquet", "filters": {**FILTERS, "from": "2026-12"}, "fileCount": 3}
    result = client.post("/analysis", json=body).json()
    assert (result["months"], result["fileCount"]) == (["2026-12"], 3)


def export(client, job, **changes):
    body = {
        "key": "results/job.parquet", "filters": FILTERS, "fileCount": 3, "format": "json",
        "scope": "filtered", "name": "bao_cao", "sep": ",", "bom": True,
        "cleaning": {**job, "rules": ALL_RULES},
    }  # fmt: skip
    return client.post("/export", json={**body, **changes})


@pytest.mark.parametrize("format_", EXPORTERS)
def test_exports_every_format(client, job, format_):
    response = export(client, job, format=format_)
    assert response.status_code == 200
    assert len(response.content) > 1000


def test_scope_all_ignores_filters_and_keeps_outliers(client, job):
    filters = {**FILTERS, "branch": "Hà Nội"}
    filtered = export(client, job, filters=filters).json()["rows"]
    everything = export(client, job, filters=filters, scope="all").json()["rows"]
    assert {row["branch"] for row in filtered} == {"Hà Nội"}
    assert (len(filtered), len(everything)) == (873, 2717)


def test_missing_and_outside_files_are_refused(client):
    gone = client.post("/inspect", json={"key": "nothing", "name": "a.csv"})
    assert gone.status_code == 410
    assert gone.json()["message"] == "File đã bị xóa khỏi máy chủ. Hãy tải file lên lại."
    assert client.post("/rows", json={"key": "nothing", "limit": 1}).status_code == 410
    for key in ("../secret", "/etc/passwd"):
        response = client.post("/inspect", json={"key": key, "name": "a.csv"})
        assert response.status_code == 400


def test_a_job_with_too_many_rows_is_refused(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_JOB_ROWS", 100)
    file = {"key": "upload0", "name": SAMPLE_NAMES[0], "branch": "HN", "columnMap": {"date": 1}}
    body = {"files": [file], "rules": ALL_RULES, "output": "results/x.parquet"}
    response = client.post("/clean", json=body)
    assert response.status_code == 413
    assert "Tối đa 100 dòng" in response.json()["message"]
