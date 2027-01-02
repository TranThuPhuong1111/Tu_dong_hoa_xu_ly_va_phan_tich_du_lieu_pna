"""Internal HTTP service. Only the NestJS backend calls it, after checking who owns the data."""

import os
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import anyio.to_thread
import pyarrow.parquet as pq
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from . import exporting
from .analysis import analyze, select
from .cleaning import Source, clean
from .reading import guess_branch, map_columns, read_table, too_many_rows
from .text import PipelineError, fold

STORAGE = Path(os.environ.get("STORAGE_DIR") or Path(__file__).parents[2] / "storage").resolve()
PREVIEW_ROWS = 12
MAX_JOB_ROWS = 300_000
# Each request may need a few hundred MB, so the others wait for their turn.
MAX_PARALLEL = 4


@asynccontextmanager
async def lifespan(_: FastAPI):
    anyio.to_thread.current_default_thread_limiter().total_tokens = MAX_PARALLEL
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.exception_handler(PipelineError)
def explain(_: Request, error: PipelineError) -> JSONResponse:
    return JSONResponse({"message": error.message}, error.status)


def stored(key: str) -> Path:
    path = (STORAGE / key).resolve()
    if not path.is_relative_to(STORAGE):
        raise PipelineError(400, "Đường dẫn file không hợp lệ.")
    return path


def read_stored(key: str) -> bytes:
    try:
        return stored(key).read_bytes()
    except FileNotFoundError:
        raise PipelineError(410, "File đã bị xóa khỏi máy chủ. Hãy tải file lên lại.") from None


class InspectRequest(BaseModel):
    key: str
    name: str


class JobFile(BaseModel):
    key: str
    name: str
    branch: str
    columnMap: dict[str, int]


class Rules(BaseModel):
    vmap: bool
    missing: bool
    fill: bool
    nonpos: bool
    dedupe: bool
    outlier: bool


class CleanRequest(BaseModel):
    files: list[JobFile]
    rules: Rules
    output: str


class ResultRequest(BaseModel):
    """`key` is the `output` of an earlier /clean."""

    key: str

    def rows(self) -> list[dict]:
        path = stored(self.key)
        if not path.exists():
            raise PipelineError(410, "Kết quả đã bị xóa khỏi máy chủ. Hãy tải file lên lại.")
        return pq.read_table(path).to_pylist()


class RowsRequest(ResultRequest):
    q: str = ""
    limit: int


class Filters(BaseModel):
    from_: str = Field("", alias="from")
    branch: str = ""
    category: str = ""
    channel: str = ""


class AnalysisRequest(ResultRequest):
    filters: Filters
    fileCount: int


class Cleaning(BaseModel):
    rules: Rules
    rawRows: int
    cleanRows: int
    ruleCounts: dict[str, int]


class ExportRequest(AnalysisRequest):
    format: Literal["xlsx", "csv", "json", "html", "docx", "pptx", "parquet", "png", "zip"]
    scope: Literal["filtered", "all"]
    cleaning: Cleaning
    name: str
    sep: Literal[",", ";"]
    bom: bool


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


# Plain functions from here on, so that FastAPI runs this heavy work outside its event loop.
@app.post("/inspect")
def inspect(request: InspectRequest) -> dict:
    table = read_table(request.name, read_stored(request.key))
    return {
        "kind": table.kind,
        "format": table.format,
        "rows": len(table.data),
        "junkRows": table.junk_rows,
        "header": table.header,
        "preview": table.data[:PREVIEW_ROWS],
        "columnMap": map_columns(table.header),
        "branch": guess_branch(request.name),
    }


@app.post("/clean")
def clean_files(request: CleanRequest) -> dict:
    sources = []
    total = 0
    for file in request.files:
        table = read_table(file.name, read_stored(file.key))
        total += len(table.data)
        if total > MAX_JOB_ROWS:
            raise PipelineError(413, too_many_rows("Các file cộng lại", MAX_JOB_ROWS))
        sources.append(Source(file.name, file.branch, file.columnMap, table.data))
    rows, summary = clean(sources, request.rules.model_dump())
    output = stored(request.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    # Swapped in at once, so that nobody reads half a file.
    draft = output.with_name(f"{output.name}.{uuid.uuid4().hex}")
    draft.write_bytes(exporting.to_parquet(rows))
    draft.replace(output)
    revenue = analyze(rows, {}, len(sources))["kpi"]["revenue"]
    return {**summary, "revenue": revenue}


@app.post("/rows")
def search_rows(request: RowsRequest) -> dict:
    rows = request.rows()
    q = fold(request.q)
    if q:
        rows = [r for r in rows if q in fold(f"{r['order_id']} {r['product']} {r['customer_id']}")]
    return {"total": len(rows), "rows": [exporting.row_json(r) for r in rows[: request.limit]]}


@app.post("/analysis")
def analyze_result(request: AnalysisRequest) -> dict:
    return analyze(request.rows(), request.filters.model_dump(by_alias=True), request.fileCount)


@app.post("/export")
def export(request: ExportRequest) -> Response:
    rows = request.rows()
    filters = request.filters.model_dump(by_alias=True) if request.scope == "filtered" else {}
    report = exporting.Report(
        rows=select(rows, filters) if request.scope == "filtered" else rows,
        analysis=analyze(rows, filters, request.fileCount),
        cleaning=request.cleaning.model_dump(),
        name=request.name,
        separator=request.sep,
        bom=request.bom,
    )
    content = exporting.EXPORTERS[request.format](report)
    return Response(content, media_type="application/octet-stream")
