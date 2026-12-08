import hashlib
import hmac
import os
import re
import secrets
from contextlib import contextmanager
from types import SimpleNamespace
from typing import Literal

import psycopg2
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from local_db import get_sqlite_conn, hash_password as _local_hash_password

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    os.getenv(
        "DATABASE_URL",
        "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
    ),
)

COOKIE_NAME = "hydroai_session"
SESSION_TTL_HOURS = int(os.getenv("HYDROAI_SESSION_TTL_HOURS", "168"))
COOKIE_SECURE = os.getenv("HYDROAI_AUTH_COOKIE_SECURE", "false").lower() == "true"

if not 1 <= SESSION_TTL_HOURS <= 720:
    raise ValueError("HYDROAI_SESSION_TTL_HOURS must be between 1 and 720.")

router = APIRouter(prefix="/auth", tags=["authentication"])


class SignUpRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    # Admin is intentionally excluded from public registration.
    role: Literal["customer", "provider"]


class SignInRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


@contextmanager
def _database_connection():
    connection = psycopg2.connect(DB_DSN, connect_timeout=3)
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def _storage_unavailable() -> HTTPException:
    return HTTPException(
        status_code=503,
        detail="Account storage is unavailable. Check the HydroAI database configuration.",
    )


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived_key = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=64,
    )
    return f"scrypt${salt.hex()}${derived_key.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, salt_hex, key_hex = stored_hash.split("$")
        if algorithm != "scrypt":
            return False

        expected_key = bytes.fromhex(key_hex)
        actual_key = hashlib.scrypt(
            password.encode("utf-8"),
            salt=bytes.fromhex(salt_hex),
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected_key),
        )
    except (ValueError, TypeError):
        return False

    return hmac.compare_digest(actual_key, expected_key)


def _normalize_email(email: str) -> str:
    normalized = email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    return normalized


def _public_user(row: tuple) -> dict:
    return {
        "id": row[0],
        "name": row[1],
        "email": row[2],
        "role": row[3],
    }


def _new_session(cursor, user_id: int) -> str:
    cursor.execute("DELETE FROM hydroai_sessions WHERE expires_at <= NOW();")

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    cursor.execute(
        """
        INSERT INTO hydroai_sessions (token_hash, user_id, expires_at)
        VALUES (%s, %s, NOW() + (%s * INTERVAL '1 hour'));
        """,
        (token_hash, user_id, SESSION_TTL_HOURS),
    )
    return token


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_HOURS * 60 * 60,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


@router.post("/signup", status_code=201)
def sign_up(payload: SignUpRequest, response: Response):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Name cannot be blank.")

    email = _normalize_email(payload.email)
    password_hash = _hash_password(payload.password)

    try:
        with _database_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    INSERT INTO hydroai_users (name, email, password_hash, role)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id, name, email, role;
                    """,
                    (name, email, password_hash, payload.role),
                )
                user = _public_user(cursor.fetchone())
                token = _new_session(cursor, user["id"])

    except psycopg2.errors.UniqueViolation as exc:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists.",
        ) from exc
    except psycopg2.OperationalError:
        with get_sqlite_conn() as sconn:
            scur = sconn.cursor()
            scur.execute("SELECT 1 FROM hydroai_users WHERE email = ?;", (email,))
            if scur.fetchone():
                raise HTTPException(
                    status_code=409,
                    detail="An account with this email already exists.",
                )
            scur.execute(
                """
                INSERT INTO hydroai_users (name, email, password_hash, role, is_active)
                VALUES (?, ?, ?, ?, 1);
                """,
                (name, email, password_hash, payload.role),
            )
            uid = scur.lastrowid
            user = {"id": uid, "name": name, "email": email, "role": payload.role}
            token = secrets.token_urlsafe(32)
            token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
            scur.execute(
                """
                INSERT INTO hydroai_sessions (token_hash, user_id, expires_at)
                VALUES (?, ?, datetime('now', '+' || ? || ' hours'));
                """,
                (token_hash, uid, SESSION_TTL_HOURS),
            )
    except psycopg2.Error as exc:
        raise _storage_unavailable() from exc

    _set_session_cookie(response, token)
    return {"user": user}


@router.post("/signin")
def sign_in(payload: SignInRequest, response: Response):
    email = _normalize_email(payload.email)

    try:
        with _database_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT id, name, email, role, password_hash, is_active
                    FROM hydroai_users
                    WHERE email = %s;
                    """,
                    (email,),
                )
                row = cursor.fetchone()

                if (
                    row is None
                    or not row[5]
                    or not _verify_password(payload.password, row[4])
                ):
                    raise HTTPException(
                        status_code=401,
                        detail="Email or password is incorrect.",
                    )

                user = _public_user(row[:4])
                token = _new_session(cursor, user["id"])

    except psycopg2.OperationalError:
        with get_sqlite_conn() as sconn:
            scur = sconn.cursor()
            scur.execute(
                """
                SELECT id, name, email, role, password_hash, is_active
                FROM hydroai_users
                WHERE email = ?;
                """,
                (email,),
            )
            row = scur.fetchone()
            if row is None or not row["is_active"] or not _verify_password(payload.password, row["password_hash"]):
                raise HTTPException(
                    status_code=401,
                    detail="Email or password is incorrect.",
                )
            user = {"id": row["id"], "name": row["name"], "email": row["email"], "role": row["role"]}
            token = secrets.token_urlsafe(32)
            token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
            scur.execute("DELETE FROM hydroai_sessions WHERE expires_at <= datetime('now');")
            scur.execute(
                """
                INSERT INTO hydroai_sessions (token_hash, user_id, expires_at)
                VALUES (?, ?, datetime('now', '+' || ? || ' hours'));
                """,
                (token_hash, user["id"], SESSION_TTL_HOURS),
            )
    except psycopg2.Error as exc:
        raise _storage_unavailable() from exc

    _set_session_cookie(response, token)
    return {"user": user}


@router.get("/session")
def get_session(request: Request, response: Response):
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return {"user": None}

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    try:
        with _database_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT u.id, u.name, u.email, u.role
                    FROM hydroai_sessions s
                    JOIN hydroai_users u ON u.id = s.user_id
                    WHERE s.token_hash = %s
                      AND s.expires_at > NOW()
                      AND u.is_active = TRUE;
                    """,
                    (token_hash,),
                )
                row = cursor.fetchone()

    except psycopg2.OperationalError:
        with get_sqlite_conn() as sconn:
            scur = sconn.cursor()
            scur.execute(
                """
                SELECT
                    u.id,
                    u.name,
                    u.email,
                    u.role,
                    pp.id AS provider_id,
                    u.is_active
                FROM hydroai_sessions s
                JOIN hydroai_users u ON u.id = s.user_id
                LEFT JOIN provider_profiles pp ON pp.user_id = u.id
                WHERE s.token_hash = ?
                  AND s.expires_at > datetime('now')
                  AND u.is_active = 1;
                """,
                (token_hash,),
            )
            srow = scur.fetchone()
            row = (
                (srow["id"], srow["name"], srow["email"], srow["role"], srow["provider_id"], bool(srow["is_active"]))
                if srow
                else None
            )
    except psycopg2.Error as exc:
        raise _storage_unavailable() from exc

    if row is None:
        response.delete_cookie(COOKIE_NAME, path="/", samesite="lax")
        return {"user": None}

    return {"user": _public_user(row)}


@router.post("/signout")
def sign_out(request: Request, response: Response):
    token = request.cookies.get(COOKIE_NAME)

    if token:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        try:
            with _database_connection() as connection:
                with connection.cursor() as cursor:
                    cursor.execute(
                        "DELETE FROM hydroai_sessions WHERE token_hash = %s;",
                        (token_hash,),
                    )
        except psycopg2.OperationalError:
            with get_sqlite_conn() as sconn:
                sconn.execute("DELETE FROM hydroai_sessions WHERE token_hash = ?;", (token_hash,))
        except psycopg2.Error as exc:
            raise _storage_unavailable() from exc

    response.delete_cookie(COOKIE_NAME, path="/", samesite="lax")
    return {"signed_out": True}


def get_current_user(request: Request):
    """Resolve an active authenticated user and linked provider profile."""
    token = request.cookies.get(COOKIE_NAME)

    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    try:
        with _database_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT
                        u.id,
                        u.name,
                        u.email,
                        u.role,
                        pp.id::text AS provider_id,
                        u.is_active
                    FROM hydroai_sessions s
                    JOIN hydroai_users u ON u.id = s.user_id
                    LEFT JOIN provider_profiles pp ON pp.user_id = u.id
                    WHERE s.token_hash = %s
                      AND s.expires_at > NOW()
                      AND u.is_active = TRUE;
                    """,
                    (token_hash,),
                )
                row = cursor.fetchone()

    except psycopg2.OperationalError:
        with get_sqlite_conn() as sconn:
            scur = sconn.cursor()
            scur.execute(
                """
                SELECT
                    u.id,
                    u.name,
                    u.email,
                    u.role,
                    pp.id AS provider_id,
                    u.is_active
                FROM hydroai_sessions s
                JOIN hydroai_users u ON u.id = s.user_id
                LEFT JOIN provider_profiles pp ON pp.user_id = u.id
                WHERE s.token_hash = ?
                  AND s.expires_at > datetime('now')
                  AND u.is_active = 1;
                """,
                (token_hash,),
            )
            srow = scur.fetchone()
            row = (
                (srow["id"], srow["name"], srow["email"], srow["role"], srow["provider_id"], bool(srow["is_active"]))
                if srow
                else None
            )
    except psycopg2.Error as exc:
        raise _storage_unavailable() from exc

    if row is None:
        raise HTTPException(
            status_code=401,
            detail="Session expired or account disabled. Sign in again.",
        )

    return SimpleNamespace(
        id=row[0],
        name=row[1],
        email=row[2],
        role=row[3],
        provider_id=row[4],
        is_active=row[5],
    )
