from __future__ import annotations

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.services.stream import QuoteBus
from app.workers.jobs import (
    fetch_fx_rates,
    fetch_prices,
    generate_payments_job,
    snapshot_networth_job,
)


def build_scheduler(bus: QuoteBus, timezone: str) -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler(timezone=timezone)
    scheduler.add_job(
        fetch_prices,
        "interval",
        minutes=1,
        args=[bus],
        id="fetch-prices",
        max_instances=1,
        coalesce=True,
    )
    scheduler.add_job(
        fetch_fx_rates,
        "cron",
        day_of_week="mon-fri",
        hour=18,
        minute=0,
        id="fetch-fx",
        max_instances=1,
    )
    scheduler.add_job(
        generate_payments_job, "cron", hour=0, minute=10, id="generate-payments", max_instances=1
    )
    scheduler.add_job(
        snapshot_networth_job, "cron", hour=23, minute=55, id="snapshot-networth", max_instances=1
    )
    return scheduler
