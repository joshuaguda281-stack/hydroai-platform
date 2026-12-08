#!/usr/bin/env python3
"""Train HydroAI only from independently verified PostGIS borehole outcomes.

This trainer deliberately refuses to use synthetic labels, inferred outcomes,
or unverified borehole records. It writes a new artifact atomically only after
all data-quality and spatial-validation checks pass.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import psycopg2
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, balanced_accuracy_score, roc_auc_score
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline

try:
    from db_config import DB_DSN
except ImportError:
    DB_DSN = (
        os.getenv("HYDROAI_DB_DSN")
        or os.getenv("DATABASE_URL")
        or "dbname=hydroai user=postgres password=postgres host=localhost port=5432"
    )

MODEL_OUT_PATH = Path(
    os.getenv(
        "HYDROAI_MODEL_PATH",
        os.path.expanduser("~/hydroai-platform/backend/models/groundwater_xgb.joblib"),
    )
)

FEATURE_COLUMNS = ["latitude", "longitude", "slope_deg", "nearest_fault_m"]
TRAINING_SOURCE = "Verified PostGIS borehole observations"
MIN_RECORDS = 100
MIN_PER_CLASS = 20
MIN_SPATIAL_BLOCKS = 5
SPATIAL_BLOCK_DEGREES = 0.25


class TrainingDataError(RuntimeError):
    """Raised when the available observations cannot support responsible training."""


def _table_columns(cur: Any, table_name: str) -> set[str]:
    cur.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = %s
        """,
        (table_name,),
    )
    return {row[0] for row in cur.fetchall()}


def load_verified_training_data(dsn: str = DB_DSN) -> pd.DataFrame:
    """Load only rows with verified, sourced outcomes and measured predictors."""
    with psycopg2.connect(dsn, connect_timeout=5) as conn:
        with conn.cursor() as cur:
            columns = _table_columns(cur, "boreholes")
            required = {
                "id", "geom", "is_successful", "outcome_verified",
                "slope_deg", "nearest_fault_m", "source_name",
                "source_reference",
            }
            missing = sorted(required - columns)
            if missing:
                raise TrainingDataError(
                    "The boreholes table is missing required columns: "
                    + ", ".join(missing)
                )

            cur.execute(
                """
                SELECT
                    b.id,
                    ST_Y(b.geom::geometry) AS latitude,
                    ST_X(b.geom::geometry) AS longitude,
                    b.slope_deg,
                    b.nearest_fault_m,
                    b.is_successful,
                    b.source_name,
                    b.source_reference,
                    b.data_quality_status
                FROM boreholes AS b
                WHERE b.geom IS NOT NULL
                  AND b.outcome_verified IS TRUE
                  AND b.is_successful IS NOT NULL
                  AND b.slope_deg IS NOT NULL
                  AND b.nearest_fault_m IS NOT NULL
                  AND NULLIF(BTRIM(b.source_name), '') IS NOT NULL
                  AND NULLIF(BTRIM(b.source_reference), '') IS NOT NULL
                  AND (
                      b.data_quality_status IS NULL
                      OR LOWER(b.data_quality_status) = 'verified'
                  )
                ORDER BY b.id
                """
            )
            rows = cur.fetchall()

    frame = pd.DataFrame(
        rows,
        columns=[
            "id", "latitude", "longitude", "slope_deg", "nearest_fault_m",
            "target", "source_name", "source_reference", "data_quality_status",
        ],
    )
    if frame.empty:
        raise TrainingDataError(
            "No eligible verified observations were found. Each row needs a "
            "verified outcome, source name/reference, measured slope and "
            "measured nearest-fault distance. No model was trained."
        )

    numeric = FEATURE_COLUMNS
    for column in numeric:
        frame[column] = pd.to_numeric(frame[column], errors="coerce")

    frame["target"] = frame["target"].map({True: 1, False: 0})
    frame = frame.dropna(subset=FEATURE_COLUMNS + ["target"]).copy()
    frame["target"] = frame["target"].astype(int)

    # Basic physical/range checks. Invalid observations are excluded, not repaired.
    valid = (
        frame["latitude"].between(-90, 90)
        & frame["longitude"].between(-180, 180)
        & frame["slope_deg"].between(0, 90)
        & frame["nearest_fault_m"].ge(0)
    )
    frame = frame.loc[valid].drop_duplicates(subset=["id"])

    if frame.empty:
        raise TrainingDataError("No verified rows passed coordinate and measurement checks.")

    return frame.reset_index(drop=True)


def _spatial_groups(frame: pd.DataFrame) -> np.ndarray:
    """Assign observations to coarse geographic blocks for leakage-aware holdout."""
    lat_block = np.floor(frame["latitude"].to_numpy() / SPATIAL_BLOCK_DEGREES).astype(int)
    lon_block = np.floor(frame["longitude"].to_numpy() / SPATIAL_BLOCK_DEGREES).astype(int)
    return np.array([f"{lat}:{lon}" for lat, lon in zip(lat_block, lon_block)])


def _build_pipeline() -> Pipeline:
    return Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=500,
                    min_samples_leaf=2,
                    class_weight="balanced",
                    random_state=42,
                    n_jobs=-1,
                ),
            ),
        ]
    )


def _dataset_hash(frame: pd.DataFrame) -> str:
    stable = frame[
        ["id", *FEATURE_COLUMNS, "target", "source_name", "source_reference"]
    ].sort_values("id")
    payload = stable.to_csv(index=False, float_format="%.8f").encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def train_and_save_model(
    output_path: Path = MODEL_OUT_PATH,
    dsn: str = DB_DSN,
) -> dict[str, Any]:
    frame = load_verified_training_data(dsn=dsn)

    if len(frame) < MIN_RECORDS:
        raise TrainingDataError(
            f"Only {len(frame)} eligible verified records are available; "
            f"at least {MIN_RECORDS} are required."
        )

    class_counts = frame["target"].value_counts().to_dict()
    if any(class_counts.get(label, 0) < MIN_PER_CLASS for label in (0, 1)):
        raise TrainingDataError(
            "Insufficient class balance. At least "
            f"{MIN_PER_CLASS} verified successful and {MIN_PER_CLASS} verified "
            f"unsuccessful outcomes are required. Current counts: {class_counts}"
        )

    groups = _spatial_groups(frame)
    if len(np.unique(groups)) < MIN_SPATIAL_BLOCKS:
        raise TrainingDataError(
            f"Only {len(np.unique(groups))} spatial blocks are represented; "
            f"at least {MIN_SPATIAL_BLOCKS} are required."
        )

    splitter = GroupShuffleSplit(n_splits=20, test_size=0.25, random_state=42)
    selected_split = None
    for train_idx, test_idx in splitter.split(frame, frame["target"], groups):
        y_train = frame.iloc[train_idx]["target"]
        y_test = frame.iloc[test_idx]["target"]
        if y_train.nunique() == 2 and y_test.nunique() == 2:
            selected_split = (train_idx, test_idx)
            break

    if selected_split is None:
        raise TrainingDataError(
            "Could not create a spatially separated train/test split containing "
            "both outcome classes. Collect more geographically distributed data."
        )

    train_idx, test_idx = selected_split
    X = frame[FEATURE_COLUMNS]
    y = frame["target"].to_numpy(dtype=int)

    pipeline = _build_pipeline()
    pipeline.fit(X.iloc[train_idx], y[train_idx])

    y_pred = pipeline.predict(X.iloc[test_idx])
    y_prob = pipeline.predict_proba(X.iloc[test_idx])[:, 1]
    y_test = y[test_idx]

    metrics = {
        "accuracy": float(accuracy_score(y_test, y_pred)),
        "balanced_accuracy": float(balanced_accuracy_score(y_test, y_pred)),
        "roc_auc": float(roc_auc_score(y_test, y_prob)),
        "test_records": int(len(test_idx)),
        "train_records": int(len(train_idx)),
        "test_spatial_blocks": int(len(np.unique(groups[test_idx]))),
    }

    # Refit the accepted pipeline on all eligible observations after evaluation.
    pipeline.fit(X, y)

    artifact = {
        "artifact_version": 2,
        "pipeline": pipeline,
        "feature_columns": FEATURE_COLUMNS,
        "training_source": TRAINING_SOURCE,
        "training_records": int(len(frame)),
        "class_counts": {str(k): int(v) for k, v in class_counts.items()},
        "dataset_sha256": _dataset_hash(frame),
        "validation_method": "GroupShuffleSplit by 0.25-degree spatial blocks",
        "validation_metrics": metrics,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "limitations": [
            "Predictive performance is conditional on the provenance and geographic "
            "coverage of the verified observations.",
            "Spatial holdout is not a substitute for independent external validation.",
            "This classifier estimates the recorded borehole success label only; "
            "it does not predict yield, depth, or water quality.",
        ],
    }

    output_path = Path(output_path).expanduser()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            prefix=f".{output_path.name}.",
            suffix=".tmp",
            dir=output_path.parent,
            delete=False,
        ) as temp_file:
            temp_path = Path(temp_file.name)
        joblib.dump(artifact, temp_path)
        os.replace(temp_path, output_path)
    finally:
        if temp_path is not None and temp_path.exists():
            temp_path.unlink(missing_ok=True)

    print(f"Model saved: {output_path}")
    print(f"Verified training records: {len(frame)}")
    print(f"Class counts: {class_counts}")
    print("Spatial holdout metrics:")
    print(json.dumps(metrics, indent=2))
    return artifact


if __name__ == "__main__":
    try:
        train_and_save_model()
    except TrainingDataError as exc:
        print(f"[HydroAI training blocked] {exc}", file=sys.stderr)
        sys.exit(2)
    except Exception as exc:
        print(f"[HydroAI training error] {exc}", file=sys.stderr)
        sys.exit(1)
