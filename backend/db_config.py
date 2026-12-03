
import os


def get_database_dsn() -> str:
    """
    Return the PostgreSQL connection string.

    Production deployments should set HYDROAI_DB_DSN or DATABASE_URL.
    The local default preserves compatibility with the existing setup.
    """
    dsn = (
        os.getenv("HYDROAI_DB_DSN")
        or os.getenv("DATABASE_URL")
        or "dbname=hydroai user=postgres password=postgres "
           "host=localhost port=5432"
    ).strip()

    if not dsn:
        raise RuntimeError(
            "Database DSN is missing. Set HYDROAI_DB_DSN or DATABASE_URL."
        )

    return dsn


DB_DSN = get_database_dsn()
