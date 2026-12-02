from __future__ import annotations

import asyncio
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser, get_current_user, get_session
from app.schemas.api import (
    AccountDTO,
    AdvanceTaxRungDTO,
    AllocationEntryDTO,
    AttentionDTO,
    BalancePointDTO,
    BondDTO,
    BrokerRollupDTO,
    CalendarEventDTO,
    CreditCardDTO,
    DepositDTO,
    ForeignAssetDTO,
    FxRateDTO,
    HoldingDTO,
    ImportResultDTO,
    IncomeEntryDTO,
    IncomeSummaryDTO,
    LogIncomeInput,
    MutualFundDTO,
    NetWorthDTO,
    NewSavingsAccountInput,
    NewTransactionInput,
    OtherAssetDTO,
    PhysicalAssetDTO,
    PolicyDTO,
    PpfDTO,
    ProviderHealthDTO,
    ReconciliationDTO,
    RecordBalancesInput,
    ScheduledPaymentDTO,
    ScheduleDTO,
    SplitPositionDTO,
    TaxDocumentDTO,
    TaxSourceDTO,
    TransactionDTO,
    TrendPointDTO,
)
from app.services import read
from app.services.imports import import_csv
from app.services.ledger import post_transaction, reverse_transaction
from app.services.stream import QuoteBus, sse_quote
from app.services.writes import create_savings_account, log_income, record_balances
from app.workers.scheduler import request_catch_up

router = APIRouter()


@router.get("/networth", response_model=NetWorthDTO, tags=["net worth"])
async def get_networth(session: AsyncSession = Depends(get_session)):
    return await read.networth(session)


@router.get("/networth/trend", response_model=list[TrendPointDTO], tags=["net worth"])
async def get_trend(
    first: date | None = Query(None, alias="from", description="First date, inclusive"),
    last: date | None = Query(None, alias="to", description="Last date, inclusive"),
    session: AsyncSession = Depends(get_session),
):
    """The daily net-worth series, one point per completed day."""
    if first and last and last < first:
        raise HTTPException(status_code=422, detail="`to` is before `from`")
    return await read.trend(session, first, last)


@router.get("/networth/allocation", response_model=list[AllocationEntryDTO], tags=["net worth"])
async def get_allocation(session: AsyncSession = Depends(get_session)):
    return await read.allocation(session)


@router.get("/networth/attention", response_model=list[AttentionDTO], tags=["net worth"])
async def get_attention(session: AsyncSession = Depends(get_session)):
    return await read.attention(session)


@router.get("/holdings", response_model=list[HoldingDTO], tags=["portfolio"])
async def get_holdings(session: AsyncSession = Depends(get_session)):
    return await read.holdings(session)


@router.get("/brokers/rollup", response_model=list[BrokerRollupDTO], tags=["portfolio"])
async def get_broker_rollup(session: AsyncSession = Depends(get_session)):
    return await read.broker_rollup(session)


@router.get("/brokers/split-positions", response_model=list[SplitPositionDTO], tags=["portfolio"])
async def get_split_positions(session: AsyncSession = Depends(get_session)):
    return await read.split_positions(session)


@router.get("/brokers/reconciliation", response_model=list[ReconciliationDTO], tags=["portfolio"])
async def get_reconciliation(session: AsyncSession = Depends(get_session)):
    return await read.reconciliation(session)


@router.get("/accounts", response_model=list[AccountDTO], tags=["accounts"])
async def get_accounts(session: AsyncSession = Depends(get_session)):
    return await read.accounts(session)


@router.post("/accounts", status_code=status.HTTP_201_CREATED, tags=["accounts"])
async def create_account(
    payload: NewSavingsAccountInput,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return {"id": str(await create_savings_account(session, user, payload))}


@router.get("/balances/history", response_model=list[BalancePointDTO], tags=["accounts"])
async def get_balance_history(session: AsyncSession = Depends(get_session)):
    return await read.balance_history(session)


@router.post("/balances", status_code=status.HTTP_201_CREATED, tags=["accounts"])
async def create_balances(
    payload: RecordBalancesInput,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return {"recorded": await record_balances(session, user, payload)}


@router.get("/deposits", response_model=list[DepositDTO], tags=["instruments"])
async def get_deposits(session: AsyncSession = Depends(get_session)):
    return await read.deposits(session)


@router.get("/bonds", response_model=list[BondDTO], tags=["instruments"])
async def get_bonds(session: AsyncSession = Depends(get_session)):
    return await read.bonds(session)


@router.get("/ppf", response_model=list[PpfDTO], tags=["instruments"])
async def get_ppf(session: AsyncSession = Depends(get_session)):
    return await read.ppf(session)


@router.get("/mutual-funds", response_model=list[MutualFundDTO], tags=["instruments"])
async def get_mutual_funds(session: AsyncSession = Depends(get_session)):
    return await read.mutual_funds(session)


@router.get("/other-assets", response_model=list[OtherAssetDTO], tags=["assets"])
async def get_other_assets(session: AsyncSession = Depends(get_session)):
    return await read.other_assets(session)


@router.get("/physical-assets", response_model=list[PhysicalAssetDTO], tags=["assets"])
async def get_physical_assets(session: AsyncSession = Depends(get_session)):
    return await read.physical_assets(session)


@router.get("/policies", response_model=list[PolicyDTO], tags=["insurance"])
async def get_policies(session: AsyncSession = Depends(get_session)):
    return await read.policies(session)


@router.get("/credit-cards", response_model=list[CreditCardDTO], tags=["accounts"])
async def get_credit_cards(session: AsyncSession = Depends(get_session)):
    return await read.credit_cards(session)


@router.get("/transactions", response_model=list[TransactionDTO], tags=["ledger"])
async def get_transactions(session: AsyncSession = Depends(get_session)):
    return await read.transactions(session)


@router.post("/transactions", status_code=status.HTTP_201_CREATED, tags=["ledger"])
async def create_transaction(
    payload: NewTransactionInput,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    transaction_id = await post_transaction(session, user, payload)
    request_catch_up()
    return {"id": str(transaction_id)}


@router.post(
    "/transactions/{transaction_id}/reverse", status_code=status.HTTP_201_CREATED, tags=["ledger"]
)
async def reverse_posted_transaction(
    transaction_id: UUID,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    reversal_id = await reverse_transaction(session, user, transaction_id)
    request_catch_up()
    return {"id": str(reversal_id)}


@router.get("/calendar", response_model=list[CalendarEventDTO], tags=["calendar"])
async def get_calendar(session: AsyncSession = Depends(get_session)):
    return await read.calendar_events(session)


@router.get("/schedules", response_model=list[ScheduleDTO], tags=["income"])
async def get_schedules(session: AsyncSession = Depends(get_session)):
    return await read.schedules(session)


@router.get("/schedules/payments", response_model=list[ScheduledPaymentDTO], tags=["income"])
async def get_schedule_payments(session: AsyncSession = Depends(get_session)):
    return await read.scheduled_payments(session)


@router.get("/income/log", response_model=list[IncomeEntryDTO], tags=["income"])
async def get_income_log(fy: str, session: AsyncSession = Depends(get_session)):
    return await read.income_log(session, fy)


@router.get("/income/summary", response_model=IncomeSummaryDTO, tags=["income"])
async def get_income_summary(fy: str, session: AsyncSession = Depends(get_session)):
    return await read.income_summary(session, fy)


@router.post("/income/log", status_code=status.HTTP_201_CREATED, tags=["income"])
@router.post("/income", status_code=status.HTTP_201_CREATED, include_in_schema=False)
async def create_income(
    payload: LogIncomeInput,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return {"id": str(await log_income(session, user, payload))}


@router.get("/tax/sources", response_model=list[TaxSourceDTO], tags=["tax"])
async def get_tax_sources(fy: str, session: AsyncSession = Depends(get_session)):
    return await read.tax_sources(session, fy)


@router.get("/tax/advance", response_model=list[AdvanceTaxRungDTO], tags=["tax"])
async def get_advance_tax(fy: str, session: AsyncSession = Depends(get_session)):
    return await read.advance_tax(session, fy)


@router.get("/tax/foreign-assets", response_model=list[ForeignAssetDTO], tags=["tax"])
async def get_foreign_assets(cy: int, session: AsyncSession = Depends(get_session)):
    return await read.foreign_assets(session, cy)


@router.get("/tax/documents", response_model=list[TaxDocumentDTO], tags=["tax"])
async def get_tax_documents(fy: str, session: AsyncSession = Depends(get_session)):
    return await read.tax_documents(session, fy)


@router.get("/providers/health", response_model=list[ProviderHealthDTO], tags=["providers"])
async def get_provider_health(session: AsyncSession = Depends(get_session)):
    return await read.provider_health(session)


@router.get("/fx/rates", response_model=list[FxRateDTO], tags=["providers"])
async def get_fx_rates(session: AsyncSession = Depends(get_session)):
    return await read.fx_rates(session)


@router.post(
    "/import/{mapper}",
    response_model=ImportResultDTO,
    status_code=status.HTTP_201_CREATED,
    tags=["imports"],
)
async def upload_import(
    mapper: str,
    file: UploadFile = File(...),
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await import_csv(session, user, mapper, file)


@router.get("/stream/prices", tags=["providers"])
async def stream_prices(request: Request, _user: CurrentUser = Depends(get_current_user)):
    bus: QuoteBus = request.app.state.quote_bus

    async def events():
        async with bus.subscribe() as queue:
            while not await request.is_disconnected():
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15)
                    yield sse_quote(event)
                except TimeoutError:
                    yield ": keepalive\n\n"

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
