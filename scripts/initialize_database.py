"""Create only this project's database using the original ORM and roster seeder."""
import json


def main():
    from sqlalchemy import inspect, select, func, text
    from backend.database import Base, engine, SessionLocal, SQL_DATABASE
    from backend import models
    from backend.schema import ensure_schema
    from scripts.seed_roster import main as seed_main

    Base.metadata.create_all(engine)
    ensure_schema(engine)
    seed_main()
    with SessionLocal() as db:
        assert db.scalar(text("SELECT DB_NAME()")) == "Final_version_Footy_Ai_DB"
        print(json.dumps({
            "database": SQL_DATABASE,
            "tables": inspect(engine).get_table_names(),
            "teams": db.scalar(select(func.count()).select_from(models.Team)),
            "players": db.scalar(select(func.count()).select_from(models.Player)),
        }, indent=2))


if __name__ == "__main__":
    main()
