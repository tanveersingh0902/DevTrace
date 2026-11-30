"""Bulk publication of large, immutable analysis output via PostgreSQL COPY (Phase 9.3).

COPY runs inside the caller's transaction, so publication stays atomic. Constraints, foreign keys
and the statement-level seal guards (migration 20261205_0011) still apply: COPY fires AFTER INSERT
statement triggers with the same transition table as INSERT.
"""
from typing import Any, Iterable

from psycopg.types.json import Jsonb
from sqlalchemy import inspect
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session


def copy_rows(db: Session, model: type, rows: Iterable[dict[str, Any]]) -> int:
    """Insert attribute-keyed dictionaries (as for `insert(Model)`) with COPY. Returns the row count."""
    rows = list(rows)
    if not rows:
        return 0
    mapper = inspect(model)
    keys = list(rows[0])
    columns = [mapper.column_attrs[key].columns[0] for key in keys]
    json = [isinstance(column.type, JSONB) for column in columns]
    names = ", ".join('"' + column.name + '"' for column in columns)
    raw = db.connection().connection.driver_connection
    with raw.cursor() as cursor, cursor.copy(f'COPY "{mapper.local_table.name}" ({names}) FROM STDIN') as copy:
        for row in rows:
            copy.write_row([Jsonb(row[key]) if is_json and row[key] is not None else row[key]
                            for key, is_json in zip(keys, json)])
    return len(rows)
