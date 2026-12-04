"""Export original ORM DDL and verify the new SQL Server's schema."""
import json
from pathlib import Path
from sqlalchemy import inspect, text
from sqlalchemy.schema import CreateTable, CreateIndex
from backend.database import Base, engine, SQL_DATABASE
from backend import models


def main():
    directory = Path(__file__).resolve().parents[1] / "database"
    directory.mkdir(exist_ok=True)
    ddl = [f"-- Schema from the original SQLAlchemy models.\nUSE [{SQL_DATABASE}];\nGO\n"]
    for table in Base.metadata.sorted_tables:
        ddl.append(str(CreateTable(table).compile(engine)).strip() + ";\nGO\n")
        ddl.extend(str(CreateIndex(index).compile(engine)) + ";\nGO\n" for index in table.indexes)
    (directory / "schema.sql").write_text("\n".join(ddl), encoding="utf-8")
    inspector = inspect(engine)
    report = {"database": SQL_DATABASE, "tables": {}}
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT DB_NAME()")) == SQL_DATABASE
        for name, table in Base.metadata.tables.items():
            columns = inspector.get_columns(name)
            assert {c['name'] for c in columns} == set(table.columns.keys()), name
            actual_fk = {(tuple(f['constrained_columns']), f['referred_table'], tuple(f['referred_columns'])) for f in inspector.get_foreign_keys(name)}
            expected_fk = {((f.parent.name,), f.column.table.name, (f.column.name,)) for f in table.foreign_keys}
            assert actual_fk == expected_fk, name
            report['tables'][name] = {
                "columns": [{"name": c['name'], "type": str(c['type']), "nullable": c['nullable']} for c in columns],
                "primary_key": inspector.get_pk_constraint(name),
                "foreign_keys": inspector.get_foreign_keys(name),
                "indexes": inspector.get_indexes(name),
                # SQL Server reports UNIQUE constraints through its indexes;
                # SQLAlchemy's MSSQL get_unique_constraints is not implemented.
                "unique_constraints": [index for index in inspector.get_indexes(name) if index.get("unique")],
                "rows": connection.scalar(text(f"SELECT COUNT(*) FROM [{name}]")),
            }
    (directory / "verified-schema.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Verified {len(report['tables'])} tables and all columns/foreign keys in {SQL_DATABASE}.")


if __name__ == "__main__":
    main()
