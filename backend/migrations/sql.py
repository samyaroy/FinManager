"""Loaders for the reviewed .sql files each revision executes.

Deliberately a separate module from env.py: env.py runs the migrations at
import time, so a revision importing helpers from it re-enters the runner
and hangs.
"""

from __future__ import annotations

from pathlib import Path

SCHEMA_DIR = Path(__file__).resolve().parent.parent / "db" / "schema"


def read_sql(name: str) -> str:
    """The forward DDL for a revision."""
    return (SCHEMA_DIR / name).read_text()


def read_down_sql(name: str) -> str:
    """Its reversal — drops with CASCADE, so dependency order is handled."""
    return (SCHEMA_DIR / "down" / name).read_text()
