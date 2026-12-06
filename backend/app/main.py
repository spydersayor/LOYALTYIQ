"""FastAPI application entry point for LOYALTYIQ."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import APP_NAME, APP_TAGLINE, APP_VERSION, CORS_ORIGINS
from app.database import init_db
from app.ml.predictor import predictor_service
from app.routers import analytics, analyze, auth, campaigns, copilot, customers, health, intelligence, retention
from app.seed import seed_database_if_empty


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    predictor_service.ensure_loaded()
    seed_database_if_empty()
    yield


app = FastAPI(
    title=APP_NAME,
    description=f"{APP_TAGLINE} — Intelligent Customer Retention & Explainable AI Platform",
    version=APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "status": "error",
            "error": "Validation failed",
            "details": jsonable_encoder(exc.errors()),
        },
    )


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(analyze.router)
app.include_router(customers.router)
app.include_router(retention.router)
app.include_router(analytics.router)
app.include_router(intelligence.router)
app.include_router(copilot.router)
app.include_router(campaigns.router)

