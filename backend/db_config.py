import os

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    os.getenv(
        "DATABASE_URL",
        "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
    ),
)
