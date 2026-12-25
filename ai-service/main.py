"""Internal investigation API. Express authenticates callers and supplies saved cases."""
import asyncio
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, ValidationError

from agent.orchestrator import run_investigation, run_investigation_document
from ai.fetch_ch import RegistryUnavailable
from ai.gemini_extractor import ExtractionUnavailable

load_dotenv(Path(__file__).resolve().with_name(".env"))
app = FastAPI(title="Unshell AI Microservice", version="2.1")
MAX_PDF = 50 * 1024 * 1024


class InvestigateAPIRequest(BaseModel):
    crn: str
    mode: str | None = "api"


class SavedCase(BaseModel):
    thread_id: str
    is_dead_end: bool
    graph: dict[str, list[dict]]
    crn: str | None = None
    stats: dict | None = None
    officers: list[dict] | None = None
    risk_score: int | None = None
    fatal_flags: list[str] | None = None
    cumulative_vectors: list[str] | None = None
    warnings: list[str] | None = None


@dataclass
class Progress:
    stage: str = "Starting investigation"
    percent: int = 2
    finished: bool = False

    def update(self, stage: str, percent: int):
        if not self.finished:
            self.stage, self.percent = stage, percent


# One worker for the internal service. Only stage names and percentages live here.
_jobs: dict[UUID, Progress] = {}


@app.get("/progress/{progress_id}")
async def progress(progress_id: UUID):
    job = _jobs.get(progress_id)
    if job is None:
        raise HTTPException(404, "No active investigation.")
    return {"stage": job.stage, "percent": job.percent}


async def _execute(progress_id, function, *args, **kwargs):
    if progress_id in _jobs:
        raise HTTPException(409, "Duplicate progress ID.")
    job = Progress()
    loop = asyncio.get_running_loop()
    if progress_id:
        _jobs[progress_id] = job

    def report(stage, percent):
        loop.call_soon_threadsafe(job.update, stage, percent)

    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(function, *args, progress=report, **kwargs), timeout=120,
        )
        job.update("Complete", 100)
        return result
    except asyncio.TimeoutError as exc:
        raise HTTPException(504, "Investigation timed out.") from exc
    except (RegistryUnavailable, ExtractionUnavailable) as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, "Investigation failed.") from exc
    finally:
        if job.percent != 100:
            job.update("Investigation failed", job.percent)
        job.finished = True
        if progress_id:
            loop.call_later(30, _jobs.pop, progress_id, None)


async def _pdf(file: UploadFile) -> bytes:
    if file.content_type != "application/pdf":
        raise HTTPException(415, "Upload a PDF.")
    data = await file.read(MAX_PDF + 1)
    if len(data) > MAX_PDF:
        raise HTTPException(413, "PDF exceeds 50 MB.")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(422, "Upload a valid PDF.")
    return data


@app.get("/health")
async def health_check():
    return {"status": "ok", "service": "unshell-ai", "version": app.version}


@app.post("/investigate")
async def investigate(request: InvestigateAPIRequest, x_progress_id: UUID | None = Header(None)):
    return await _execute(x_progress_id, run_investigation, request.crn)


@app.post("/investigate/document")
async def investigate_document(file: UploadFile = File(...), x_progress_id: UUID | None = Header(None)):
    return await _execute(
        x_progress_id, run_investigation_document, await _pdf(file), file.filename or "document.pdf",
    )


@app.post("/approve/{thread_id}")
async def approve(
    thread_id: str, file: UploadFile = File(...), previous: str = Form(...),
    x_progress_id: UUID | None = Header(None),
):
    try:
        case = SavedCase.model_validate_json(previous)
    except ValidationError as exc:
        raise HTTPException(422, "Invalid saved investigation.") from exc
    if not case.is_dead_end or case.thread_id != thread_id:
        raise HTTPException(409, "No matching unresolved investigation.")
    if not case.graph.get("nodes") or not case.graph.get("edges"):
        raise HTTPException(422, "No prior evidence to link.")
    return await _execute(
        x_progress_id, run_investigation_document, await _pdf(file),
        file.filename or "supplement.pdf", previous=case.model_dump(exclude_none=True),
    )
