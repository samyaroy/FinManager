"""The ingest_runs log: what each price, FX or snapshot run did and could not do.

A run row is written when the run starts and completed when it ends, each in
its own short transaction, so the log survives a rollback of the work it
describes and a crashed run shows up as one that never finished.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass, field
from datetime import date
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

SessionFactory = Callable[[], AbstractAsyncContextManager[AsyncSession]]


@dataclass
class IngestRun:
    job: str
    first_date: date | None = None
    last_date: date | None = None
    rows_upserted: int = 0
    symbols_missing: set[str] = field(default_factory=set)
    warnings: list[str] = field(default_factory=list)
    # Failures of one provider or one batch that did not stop the run.
    errors: list[str] = field(default_factory=list)
    id: UUID | None = None

    def cover(self, first: date, last: date) -> None:
        """Widen the run's target date range to include [first, last]."""
        self.first_date = first if self.first_date is None else min(self.first_date, first)
        self.last_date = last if self.last_date is None else max(self.last_date, last)

    def warn(self, message: str) -> None:
        if message not in self.warnings:
            self.warnings.append(message)

    @property
    def status(self) -> str:
        return "PARTIAL" if self.symbols_missing or self.errors else "OK"


_FINISH = text("""
    UPDATE ingest_runs SET
      finished_at = now(),
      status = CAST(:status AS ingest_status),
      target_dates = CASE WHEN CAST(:lo AS date) IS NULL THEN NULL
                          ELSE daterange(CAST(:lo AS date), CAST(:hi AS date), '[]') END,
      rows_upserted = :rows,
      symbols_missing = :missing,
      warnings = :warnings,
      error = :error
    WHERE id = :id
""")


@asynccontextmanager
async def ingest_run(
    job: str, sessions: SessionFactory, *, dry_run: bool = False
) -> AsyncIterator[IngestRun]:
    """Log one run. An exception marks it FAILED and propagates.

    A dry run collects the same warnings and counts but writes no row.
    """
    run = IngestRun(job)
    if dry_run:
        yield run
        return
    async with sessions() as session:
        run.id = (
            await session.execute(
                text("INSERT INTO ingest_runs(job) VALUES (:job) RETURNING id"), {"job": job}
            )
        ).scalar_one()
    try:
        yield run
    except BaseException as exc:
        await _finish(run, sessions, "FAILED", f"{type(exc).__name__}: {exc}"[:1000])
        raise
    errors = "; ".join(run.errors)[:1000] or None
    await _finish(run, sessions, run.status, errors)


async def _finish(run: IngestRun, sessions: SessionFactory, status: str, error: str | None):
    async with sessions() as session:
        await session.execute(
            _FINISH,
            {
                "id": run.id,
                "status": status,
                "lo": run.first_date,
                "hi": run.last_date,
                "rows": run.rows_upserted,
                "missing": sorted(run.symbols_missing),
                "warnings": run.warnings,
                "error": error,
            },
        )


async def record_run(session: AsyncSession, run: IngestRun, status: str | None = None) -> None:
    """Write a finished run in one statement, for jobs too frequent to log twice."""
    await session.execute(
        text("""
            INSERT INTO ingest_runs(
              job, finished_at, status, target_dates, rows_upserted,
              symbols_missing, warnings, error)
            VALUES (
              :job, now(), CAST(:status AS ingest_status),
              CASE WHEN CAST(:lo AS date) IS NULL THEN NULL
                   ELSE daterange(CAST(:lo AS date), CAST(:hi AS date), '[]') END,
              :rows, :missing, :warnings, :error)
        """),
        {
            "job": run.job,
            "status": status or run.status,
            "lo": run.first_date,
            "hi": run.last_date,
            "rows": run.rows_upserted,
            "missing": sorted(run.symbols_missing),
            "warnings": run.warnings,
            "error": "; ".join(run.errors)[:1000] or None,
        },
    )


async def last_success(session: AsyncSession, job: str) -> date | None:
    """The last target date of the most recent OK or PARTIAL run of `job`."""
    result = await session.execute(
        text("""
            SELECT upper(target_dates) - 1 FROM ingest_runs
             WHERE job = :job AND status IN ('OK','PARTIAL') AND target_dates IS NOT NULL
             ORDER BY finished_at DESC LIMIT 1
        """),
        {"job": job},
    )
    return result.scalar_one_or_none()
