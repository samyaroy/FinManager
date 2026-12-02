from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator, model_validator
from pydantic.alias_generators import to_camel

DecimalString = Annotated[
    Decimal, PlainSerializer(lambda value: format(value, "f"), return_type=str)
]
Currency = Literal["INR", "USD", "AED"]
SourceKind = Literal["LIVE", "DELAYED", "EOD", "DERIVED", "MANUAL"]


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class MoneyDTO(ApiModel):
    amount: DecimalString
    currency: Currency


class PricedDTO(ApiModel):
    price: MoneyDTO
    source: SourceKind
    as_of: datetime
    provider: str | None = None


class InstrumentDTO(ApiModel):
    uid: str
    name: str
    ticker: str | None = None
    isin: str | None
    isin_status: Literal["valid", "unresolved", "not_applicable", "invalid"]
    asset_class: Literal[
        "cash", "debt", "equity", "gold", "crypto", "physical", "protection", "liability"
    ]
    legal_form: Literal[
        "savings_account",
        "fixed_deposit",
        "recurring_deposit",
        "government_scheme",
        "bond",
        "sovereign_gold_bond",
        "mutual_fund",
        "listed_equity",
        "crypto_token",
        "vehicle",
        "jewellery",
        "insurance_policy",
        "credit_card",
        "other",
    ]
    currency: Currency
    exchange: Literal["NSE", "BSE", "NASDAQ", "NYSE", "DFM", "ADX", "OTC"] | None = None
    category_key: str


class HoldingDTO(ApiModel):
    id: str
    instrument: InstrumentDTO
    broker: str
    quantity: DecimalString
    average_cost: MoneyDTO
    invested: MoneyDTO
    price: PricedDTO
    value_inr: MoneyDTO
    value_native: MoneyDTO
    unrealised: MoneyDTO
    unrealised_pct: float
    day_change: MoneyDTO
    day_change_pct: float


class FxRateDTO(ApiModel):
    currency: Currency
    inr_per_unit: float
    as_of: date


class ProviderHealthDTO(ApiModel):
    provider: str
    label: str
    source: SourceKind
    as_of: datetime
    failed_since: datetime | None = None


class NetWorthDTO(ApiModel):
    investable: MoneyDTO
    total_including_assets: MoneyDTO
    have: MoneyDTO
    owe: MoneyDTO
    invested: MoneyDTO
    day_change: MoneyDTO
    day_change_pct: float
    all_time_change: MoneyDTO
    all_time_change_pct: float
    xirr_pct: float | None
    target: MoneyDTO
    projected_target_date: date | None
    as_of: datetime


class TrendPointDTO(ApiModel):
    date: date
    value: MoneyDTO


# --- Price history, holding values, analytics (DAILY_PRICE_HISTORY.md §4.8) ---------

# A ratio as a decimal fraction ("0.0123" is 1.23 %), to ten places.
Ratio = Annotated[
    Decimal,
    PlainSerializer(lambda value: format(value.quantize(Decimal("1e-10")), "f"), return_type=str),
]


class DailyPriceDTO(ApiModel):
    date: date
    close: DecimalString
    adj_close: DecimalString | None
    currency: Currency
    source: str
    staleness: SourceKind


class HoldingValuePointDTO(ApiModel):
    date: date
    quantity: DecimalString
    close: DecimalString | None
    close_date: date | None
    currency: Currency
    staleness: SourceKind | None
    fx_rate: DecimalString | None
    value_inr: DecimalString | None
    cost_basis_inr: DecimalString | None
    missing_price: bool
    missing_fx: bool
    stale_price: bool


class CategoryValueDTO(ApiModel):
    key: str
    label: str
    value: MoneyDTO


class CategoryTrendPointDTO(ApiModel):
    date: date
    total: MoneyDTO
    categories: list[CategoryValueDTO]


class AnalyticsPointDTO(ApiModel):
    date: date
    value: MoneyDTO | None
    net_flow: MoneyDTO
    daily_return: Ratio | None
    growth: Ratio | None
    drawdown: Ratio | None
    # Explicit: the generated alias would be "volatility30D".
    volatility_30d: Ratio | None = Field(alias="volatility30d")
    volatility_90d: Ratio | None = Field(alias="volatility90d")


class AnalyticsSeriesDTO(ApiModel):
    scope: Literal["total", "category", "instrument"]
    key: str | None
    start_date: date
    end_date: date
    twrr: Ratio | None
    max_drawdown: Ratio | None
    # Explicit: the generated alias would be "volatility30D".
    volatility_30d: Ratio | None = Field(alias="volatility30d")
    volatility_90d: Ratio | None = Field(alias="volatility90d")
    days_per_year: int
    points: list[AnalyticsPointDTO]
    warnings: list[str]


class IngestRunDTO(ApiModel):
    id: UUID
    job: str
    started_at: datetime
    finished_at: datetime | None
    status: Literal["OK", "PARTIAL", "FAILED"] | None
    first_date: date | None
    last_date: date | None
    rows_upserted: int
    symbols_missing: list[str]
    warnings: list[str]
    error: str | None


class AllocationEntryDTO(ApiModel):
    key: str
    label: str
    current: MoneyDTO
    invested: MoneyDTO
    gain: MoneyDTO
    gain_pct: float
    day_change: MoneyDTO
    xirr_pct: float | None
    target_pct: float | None


class AttentionDTO(ApiModel):
    id: str
    kind: Literal[
        "maturing", "below_floor", "utilisation", "dormant", "ppf_window", "allocation_gap"
    ]
    badge: str
    headline: str
    detail: str
    href: str | None = None


class AccountDTO(ApiModel):
    id: str
    institution: str
    nickname: str
    purpose: str
    branch: str
    holder: str
    status: Literal["active", "dormant"]
    balance: MoneyDTO
    threshold_mode: Literal["floor", "target"]
    threshold: MoneyDTO | None
    last_updated: date
    category_key: str


class BalancePointDTO(ApiModel):
    month: str
    account_id: str
    balance: MoneyDTO


class DepositDTO(ApiModel):
    id: str
    institution: str
    type: Literal["FD", "RD", "MIS", "NSC", "KVP"]
    booked_via: str
    opened: date
    matures: date
    status: Literal["active", "matured", "closed"]
    principal: MoneyDTO
    maturity_value: MoneyDTO
    rate_pct: float


PayoutFrequency = Literal["monthly", "quarterly", "half_yearly", "annual", "on_maturity"]


class BondDTO(ApiModel):
    id: str
    issuer: str
    scheme: str
    isin: str | None
    isin_status: Literal["valid", "unresolved", "not_applicable", "invalid"]
    units: DecimalString
    held_via: str
    demat: str
    matures: date
    bond_type: Literal["SGB", "NCD", "G-Sec", "Tax-free"]
    invested: MoneyDTO
    current: MoneyDTO
    coupon_pct: float
    frequency: PayoutFrequency


class PpfDTO(ApiModel):
    id: str
    institution: str
    account: str
    branch: str
    opened: date
    matures: date
    balance: MoneyDTO
    contributed_this_fy: MoneyDTO


class MutualFundDTO(ApiModel):
    id: str
    fund_house: str
    scheme: str
    category: str
    folio: str
    units: DecimalString
    invested: MoneyDTO
    current: MoneyDTO
    nav: PricedDTO
    gain: MoneyDTO
    gain_pct: float
    xirr_pct: float | None


class OtherAssetDTO(ApiModel):
    id: str
    item: str
    type: str
    value: MoneyDTO
    note: str
    last_updated: date


class PhysicalAssetDTO(ApiModel):
    id: str
    item: str
    kind: Literal["vehicle", "jewellery"]
    registration: str | None
    acquired: date
    weight_grams: float | None
    method: str
    paid: MoneyDTO
    value_now: MoneyDTO
    change: MoneyDTO
    change_pct: float
    last_updated: date


class PolicyDTO(ApiModel):
    id: str
    policy: str
    number: str
    kind: Literal["life", "health", "motor"]
    subtype: str
    insurer: str
    cover: MoneyDTO
    annual_premium: MoneyDTO
    renewal: date
    nominee: str | None
    surrender_value: MoneyDTO | None
    deduction_section: Literal["80C", "80D"] | None


class CreditCardDTO(ApiModel):
    id: str
    card: str
    variant: str
    last4: str
    status: Literal["active", "blocked"]
    limit: MoneyDTO
    utilised: MoneyDTO
    available: MoneyDTO
    utilisation_pct: float
    due_date: date


class BrokerRollupDTO(ApiModel):
    id: str
    platform: str
    type: Literal["Broker", "Bank", "Exchange", "Registrar"]
    depository_ref: str
    positions: int
    invested: MoneyDTO
    current: MoneyDTO
    pnl: MoneyDTO
    share_pct: float


class SplitLegDTO(ApiModel):
    broker: str
    quantity: DecimalString
    average_cost: MoneyDTO


class SplitPositionDTO(ApiModel):
    instrument: str
    isin: str | None
    legs: list[SplitLegDTO]
    blended_average_cost: MoneyDTO
    total_quantity: DecimalString


class ReconciliationDTO(ApiModel):
    category_key: str
    label: str
    ledger: MoneyDTO
    sheet: MoneyDTO
    ratio: float


TransactionKind = Literal["buy", "sell", "dividend", "interest", "deposit", "withdrawal", "fee"]


class TransactionDTO(ApiModel):
    id: str
    date: date
    kind: TransactionKind
    instrument: str | None
    broker: str
    quantity: DecimalString | None
    amount: MoneyDTO
    note: str
    category_key: str


IncomeKind = Literal[
    "salary",
    "professional",
    "interest",
    "coupon",
    "dividend",
    "capital_gain",
    "reimbursement",
    "other",
]


class IncomeEntryDTO(ApiModel):
    id: str
    date: date
    source: str
    kind: IncomeKind
    payer: str
    origin: Literal["auto", "manual"]
    gross: MoneyDTO
    tds: MoneyDTO
    net: MoneyDTO
    taxable: bool
    tds_section: str | None
    note: str


class KindAmountDTO(ApiModel):
    kind: IncomeKind
    label: str
    amount: MoneyDTO


class MonthAmountDTO(ApiModel):
    month: str
    label: str
    amount: MoneyDTO


class IncomeSummaryDTO(ApiModel):
    fy: str
    gross_logged: MoneyDTO
    taxable: MoneyDTO
    tds_deducted: MoneyDTO
    auto_posted: MoneyDTO
    advance_tax_paid: MoneyDTO
    net_of_tds: MoneyDTO
    projected_landing: MoneyDTO
    by_kind: list[KindAmountDTO]
    by_month: list[MonthAmountDTO]


class ScheduleDTO(ApiModel):
    id: str
    instrument: str
    basis: MoneyDTO
    rate_pct: float
    frequency: PayoutFrequency
    per_payment: MoneyDTO
    posted_this_fy: MoneyDTO
    next_due: date | None
    remaining_this_fy: int
    taxable: bool


class ScheduledPaymentDTO(ApiModel):
    id: str
    schedule_id: str
    instrument: str
    date: date
    amount: MoneyDTO
    taxable: bool


class TaxSourceDTO(ApiModel):
    id: str
    source: str
    section: str
    projected_fy: MoneyDTO
    treatment: str
    tds_threshold: MoneyDTO | None
    tds_so_far: MoneyDTO


class AdvanceTaxRungDTO(ApiModel):
    label: str
    date: date
    cumulative_pct: float
    due: MoneyDTO
    paid: MoneyDTO
    status: Literal["paid", "due", "upcoming", "missed"]


class ForeignAssetDTO(ApiModel):
    id: str
    asset: str
    country: str
    custodian: str
    acquired: date
    peak_value: MoneyDTO
    closing_value: MoneyDTO
    income_accrued: MoneyDTO
    calendar_year: int


class TaxDocumentDTO(ApiModel):
    id: str
    document: str
    period: str
    source: str
    availability: str
    status: Literal["available", "pending", "filed", "overdue"]
    purpose: str


class CalendarEventDTO(ApiModel):
    id: str
    direction: Literal["in", "out"]
    title: str
    subtitle: str
    date: date
    amount: MoneyDTO
    category_key: str
    terms: str


class LoginInput(ApiModel):
    email: str
    password: str
    totp_code: str | None = None


class AccessTokenDTO(ApiModel):
    access_token: str


class NewTransactionInput(ApiModel):
    date: date
    kind: TransactionKind
    instrument: str | None
    broker: str
    quantity: Decimal | None
    amount: Decimal
    note: str = ""
    category_key: str


class BalanceInput(ApiModel):
    account_id: UUID
    amount: Decimal


class RecordBalancesInput(ApiModel):
    balances: list[BalanceInput] = Field(min_length=1)


class NewSavingsAccountInput(ApiModel):
    institution: str = Field(min_length=1, max_length=120)
    nickname: str = Field(min_length=1, max_length=120)
    account_number: str | None = Field(default=None, pattern=r"^[0-9]{4,34}$")
    ifsc: str | None = Field(default=None, pattern=r"^[A-Z]{4}0[A-Z0-9]{6}$")
    branch: str = Field(default="", max_length=160)
    holder: Literal["first", "second", "joint"] = "first"
    purpose: str = Field(default="", max_length=240)
    threshold_mode: Literal["none", "floor", "target"] = "none"
    threshold: Decimal | None = Field(default=None, gt=0)
    opening_balance: Decimal = Field(default=Decimal(0), ge=0)
    opened_on: date | None = None
    balance_as_of: date = Field(default_factory=date.today)

    @field_validator("institution", "nickname")
    @classmethod
    def required_text_is_not_blank(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("must not be blank")
        return normalized

    @field_validator("ifsc", mode="before")
    @classmethod
    def normalize_ifsc(cls, value):
        return value.upper() if isinstance(value, str) else value

    @model_validator(mode="after")
    def threshold_matches_mode(self) -> "NewSavingsAccountInput":
        if self.threshold_mode == "none" and self.threshold is not None:
            raise ValueError("threshold must be empty when thresholdMode is none")
        if self.threshold_mode != "none" and self.threshold is None:
            raise ValueError("threshold is required for floor or target mode")
        return self


class LogIncomeInput(ApiModel):
    date: date
    kind: IncomeKind
    payer: str
    gross: Decimal = Field(gt=0)
    tds_section: str | None = None
    tds: Decimal = Field(default=Decimal(0), ge=0)
    taxable: bool
    note: str = ""
    origin: Literal["manual"] = "manual"


class ImportResultDTO(ApiModel):
    batch_id: UUID
    rows_seen: int
    rows_written: int
    rows_skipped: int


def money(amount: Decimal | int | str, currency: str = "INR") -> MoneyDTO:
    return MoneyDTO(amount=Decimal(amount), currency=currency)
