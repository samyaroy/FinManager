"""Partial SQLAlchemy mappings over the existing, migration-owned schema.

These mappings are for querying and identity only. Alembic continues to execute
the reviewed SQL files; application metadata is never used to create or alter
tables.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    email: Mapped[str] = mapped_column(String, unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    totp_secret_ct: Mapped[bytes | None] = mapped_column(LargeBinary)
    base_currency: Mapped[str] = mapped_column(String(3))


class Institution(Base):
    __tablename__ = "institutions"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    platform_kind: Mapped[str] = mapped_column(String)
    country: Mapped[str] = mapped_column(String(2))


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), ForeignKey("users.id"))
    institution_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("institutions.id")
    )
    kind: Mapped[str] = mapped_column(String)
    label: Mapped[str] = mapped_column(Text)
    currency: Mapped[str] = mapped_column(String(3))
    number_last4: Mapped[str | None] = mapped_column(String(4))
    branch: Mapped[str | None] = mapped_column(Text)
    holder: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String)
    purpose: Mapped[str | None] = mapped_column(Text)
    purpose_type: Mapped[str] = mapped_column(String)
    balance_floor: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    balance_target: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    opened_on: Mapped[date | None] = mapped_column(Date)
    matures_on: Mapped[date | None] = mapped_column(Date)
    principal: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    interest_rate: Mapped[Decimal | None] = mapped_column(Numeric(7, 4))
    payout_frequency: Mapped[str | None] = mapped_column(String)
    maturity_value: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    credit_limit: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))


class Instrument(Base):
    __tablename__ = "instruments"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    uid: Mapped[str] = mapped_column(Text, unique=True)
    kind: Mapped[str] = mapped_column(String)
    legal_form: Mapped[str] = mapped_column(String)
    name: Mapped[str] = mapped_column(Text)
    isin: Mapped[str | None] = mapped_column(String(12))
    currency: Mapped[str] = mapped_column(String(3))
    exchange: Mapped[str | None] = mapped_column(Text)
    country: Mapped[str | None] = mapped_column(String(2))


class Transaction(Base):
    __tablename__ = "transactions"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    account_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    instrument_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True))
    txn_type: Mapped[str] = mapped_column(String)
    quantity: Mapped[Decimal] = mapped_column(Numeric(38, 18))
    price: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    cash_delta: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    fees: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    taxes: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    currency: Mapped[str] = mapped_column(String(3))
    trade_date: Mapped[date] = mapped_column(Date)
    reverses_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True))
    note: Mapped[str | None] = mapped_column(Text)


class TaxLot(Base):
    __tablename__ = "tax_lots"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    account_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    instrument_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    open_txn_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    opened_on: Mapped[date] = mapped_column(Date)
    qty_opened: Mapped[Decimal] = mapped_column(Numeric(38, 18))
    qty_remaining: Mapped[Decimal] = mapped_column(Numeric(38, 18))
    cost_per_unit: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    currency: Mapped[str] = mapped_column(String(3))


class ProviderHealth(Base):
    __tablename__ = "provider_health"
    provider: Mapped[str] = mapped_column(String, primary_key=True)
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_failure_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consecutive_failures: Mapped[int] = mapped_column(Integer)
    last_error: Mapped[str | None] = mapped_column(Text)


class ImportBatch(Base):
    __tablename__ = "import_batches"
    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    mapper: Mapped[str] = mapped_column(Text)
    file_name: Mapped[str] = mapped_column(Text)
    file_sha256: Mapped[str] = mapped_column(String(64))
    rows_seen: Mapped[int] = mapped_column(Integer)
    rows_written: Mapped[int] = mapped_column(Integer)
    rows_skipped: Mapped[int] = mapped_column(Integer)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
