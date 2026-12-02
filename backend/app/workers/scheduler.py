from __future__ import annotations

from datetime import datetime, timedelta
from functools import partial

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.services.stream import QuoteBus
from app.workers.jobs import (
    catch_up_job,
    eod_market_job,
    fetch_prices,
    fx_daily_job,
    generate_payments_job,
    maintain_partitions_job,
    snapshot_networth_job,
    tick_retention_job,
)

# A job the machine slept through runs when it wakes, if within the hour;
# anything older is the catch-up job's business.
DAILY = {"max_instances": 1, "coalesce": True, "misfire_grace_time": 3600}

_scheduler: AsyncIOScheduler | None = None


def build_scheduler(bus: QuoteBus, timezone: str) -> AsyncIOScheduler:
    """Every time below is in `timezone` (Asia/Kolkata), and every job is idempotent."""
    global _scheduler
    scheduler = AsyncIOScheduler(timezone=timezone)
    now = datetime.now(scheduler.timezone)
    # Live ticks, unchanged: they feed the dashboard, not the history.
    scheduler.add_job(
        fetch_prices,
        "interval",
        minutes=1,
        args=[bus],
        id="fetch-prices",
        max_instances=1,
        coalesce=True,
    )
    # NSE/BSE close is final shortly after 16:00 IST.
    scheduler.add_job(
        partial(eod_market_job, "IN"), "cron", day_of_week="mon-fri", hour=18, minute=30,
        id="eod-in", **DAILY,
    )
    # The previous US session, dated by its New York date; 07:30 IST is after
    # the 16:00 ET close in both EST and EDT.
    scheduler.add_job(
        partial(eod_market_job, "US"), "cron", day_of_week="tue-sat", hour=7, minute=30,
        id="eod-us", **DAILY,
    )
    # NAVs are published by about 23:00 IST; the morning run catches late ones.
    scheduler.add_job(
        partial(eod_market_job, "MF"), "cron", hour=23, minute=30, id="eod-mf", **DAILY
    )
    scheduler.add_job(
        partial(eod_market_job, "MF"), "cron", hour=8, minute=15, id="eod-mf-retry", **DAILY
    )
    # 00:15 UTC: the 00:00 UTC close of the UTC date just ended.
    scheduler.add_job(
        partial(eod_market_job, "CRYPTO"), "cron", hour=5, minute=45, id="eod-crypto", **DAILY
    )
    # IBJA's AM rate is out by midday and its PM rate in the evening; the
    # 17:45 run stores whichever is published and the catch-up upgrades AM to PM.
    scheduler.add_job(
        partial(eod_market_job, "SGB"), "cron", day_of_week="mon-fri", hour=17, minute=45,
        id="eod-sgb", **DAILY,
    )
    # ECB reference rates publish around 16:00 CET (20:30 IST in winter).
    scheduler.add_job(fx_daily_job, "cron", hour=21, minute=30, id="fx-daily", **DAILY)
    scheduler.add_job(
        generate_payments_job, "cron", hour=0, minute=10, id="generate-payments", **DAILY
    )
    # Yesterday, once every market has closed for it.
    scheduler.add_job(
        snapshot_networth_job, "cron", hour=8, minute=30, id="snapshot-networth", **DAILY
    )
    scheduler.add_job(
        maintain_partitions_job, "cron", day=1, hour=0, minute=30, id="maintain-partitions",
        next_run_time=now, **DAILY,
    )
    # After maintenance: drop old tick months that price_daily covers.
    scheduler.add_job(
        tick_retention_job, "cron", day=1, hour=1, minute=0, id="tick-retention", **DAILY
    )
    # The machine is often off: catch-up on startup is what keeps a closed
    # lid from becoming a permanent hole in the charts.
    scheduler.add_job(
        catch_up_job, "interval", hours=6, id="catch-up",
        next_run_time=now + timedelta(seconds=30), **DAILY,
    )
    _scheduler = scheduler
    return scheduler


def request_catch_up(delay_seconds: int = 60) -> None:
    """Ask for a catch-up soon, e.g. after a transaction that starts a new holding
    or backdates an old one. Repeated requests coalesce into one run; with no
    scheduler running this does nothing, and the next startup catch-up covers it."""
    if _scheduler is None or not _scheduler.running:
        return
    _scheduler.add_job(
        catch_up_job,
        "date",
        run_date=datetime.now(_scheduler.timezone) + timedelta(seconds=delay_seconds),
        id="catch-up-soon",
        replace_existing=True,
        max_instances=1,
        misfire_grace_time=3600,
    )
