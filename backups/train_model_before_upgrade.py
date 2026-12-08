
import argparse
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import psycopg2

from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.model_selection import GroupShuffleSplit
from sklearn.preprocessing import StandardScaler

from db_config import DB_DSN


MODEL_OUT_PATH = Path(
    os.getenv(
        "HYDROAI_MODEL_PATH",
        os.path.expanduser(
            "~/hydroai-platform/backend/models/groundwater_xgb.joblib"
        ),
    )
)

MINIMUM_RECORDS = int(os.getenv("HYDROAI_MIN_TRAINING_RECORDS", "100"))
MINIMUM_PER_CLASS = int(os.getenv("HYDROAI_MIN_CLASS_RECORDS", "20"))

# These must be actual site-level measurements or documented GIS-derived
# values. Neighbour outcomes are deliberately excluded to avoid leakage.
FEATURE_COLUMNS = [
    "latitude",
    "longitude",
    "slope_deg",
    "nearest_fault_m",
]

REQUIRED_COLUMNS = {
    "id",
    "geom",
    "is_successful",
    "outcome_verified",
    "slope_deg",
    "nearest_fault_m",
}


def load_verified_training_data(dsn: str = DB_DSN) -> pd.DataFrame:
    """
    Load only verified borehole outcomes with actual site-level predictors.
    Does not generate synthetic records or infer missing labels.
    """
    with psycopg2.connect(dsn, connect_timeout=5) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'boreholes';
                """
            )

            available_columns = {row[0] for row in cur.fetchall()}

            missing = REQUIRED_COLUMNS - available_columns

            if missing:
                raise RuntimeError(
                    "Training blocked. Missing required boreholes columns: "
                    + ", ".join(sorted(missing))
                    + ". Add measured, documented site-level predictors "
                      "before training."
                )

            cur.execute(
                """
                SELECT
                    id,
                    ST_Y(geom::geometry) AS latitude,
                    ST_X(geom::geometry) AS longitude,
                    slope_deg,
                    nearest_fault_m,
                    is_successful
                FROM boreholes
                WHERE outcome_verified IS TRUE
                  AND is_successful IS NOT NULL
                  AND geom IS NOT NULL
                  AND slope_deg IS NOT NULL
                  AND nearest_fault_m IS NOT NULL
                  AND slope_deg >= 0
                  AND slope_deg <= 90
                  AND nearest_fault_m >= 0;
                """
            )

            rows = cur.fetchall()

    if not rows:
        raise RuntimeError(
            "No verified borehole records with complete measured features "
            "were found. No model was trained."
        )

    df = pd.DataFrame(
        rows,
        columns=[
            "id",
            "latitude",
            "longitude",
            "slope_deg",
            "nearest_fault_m",
            "target",
        ],
    )

    df["target"] = df["target"].astype(int)

    return df


def make_spatial_groups(
    latitude: pd.Series,
    longitude: pd.Series,
    block_size_degrees: float = 0.25,
) -> np.ndarray:
    """
    Assign nearby sites to spatial blocks to reduce train/test leakage.
    This is a basic geographic blocking strategy, not a substitute for
    regional external validation.
    """
    lat_block = np.floor(latitude.to_numpy() / block_size_degrees).astype(int)
    lon_block = np.floor(longitude.to_numpy() / block_size_degrees).astype(int)

    return np.array(
        [
            f"{lat}_{lon}"
            for lat, lon in zip(lat_block, lon_block)
        ]
    )


def dataset_fingerprint(df: pd.DataFrame) -> str:
    payload = df.sort_values("id").to_json(
        orient="records",
        double_precision=8,
    )

    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def build_pipeline() -> Pipeline:
    return Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            (
                "model",
                RandomForestClassifier(
                    n_estimators=400,
                    min_samples_leaf=3,
                    class_weight="balanced",
                    random_state=42,
                    n_jobs=2,
                ),
            ),
        ]
    )


def train_and_save_model(
    output_path: Path = MODEL_OUT_PATH,
    dsn: str = DB_DSN,
):
    df = load_verified_training_data(dsn)

    if len(df) < MINIMUM_RECORDS:
        raise RuntimeError(
            f"Training blocked: {len(df)} verified records found; "
            f"at least {MINIMUM_RECORDS} are required."
        )

    class_counts = df["target"].value_counts()

    if len(class_counts) != 2:
        raise RuntimeError(
            "Training requires both successful and unsuccessful "
            "verified borehole outcomes."
        )

    if int(class_counts.min()) < MINIMUM_PER_CLASS:
        raise RuntimeError(
            "Training blocked: each outcome class must contain at least "
            f"{MINIMUM_PER_CLASS} verified records. Current counts: "
            f"{class_counts.to_dict()}"
        )

    groups = make_spatial_groups(df["latitude"], df["longitude"])

    if len(np.unique(groups)) < 5:
        raise RuntimeError(
            "Training blocked: fewer than five geographic blocks exist. "
            "Collect spatially distributed verified observations."
        )

    X = df[FEATURE_COLUMNS].astype(float)
    y = df["target"].to_numpy(dtype=int)

    splitter = GroupShuffleSplit(
        n_splits=1,
        test_size=0.25,
        random_state=42,
    )

    train_indices, test_indices = next(
        splitter.split(X, y, groups=groups)
    )

    X_train = X.iloc[train_indices]
    X_test = X.iloc[test_indices]
    y_train = y[train_indices]
    y_test = y[test_indices]

    if len(np.unique(y_train)) != 2 or len(np.unique(y_test)) != 2:
        raise RuntimeError(
            "Spatial validation split does not contain both outcome "
            "classes in training and testing. Collect more geographically "
            "distributed observations."
        )

    pipeline = build_pipeline()
    pipeline.fit(X_train, y_train)

    predictions = pipeline.predict(X_test)
    probabilities = pipeline.predict_proba(X_test)[:, 1]

    accuracy = float(accuracy_score(y_test, predictions))
    auc = float(roc_auc_score(y_test, probabilities))

    artifact = {
        "artifact_version": 2,
        "model_type": "RandomForestClassifier",
        "pipeline": pipeline,
        "feature_columns": FEATURE_COLUMNS,
        "training_source": "Verified PostGIS borehole observations",
        "training_records": int(len(df)),
        "training_class_counts": {
            str(key): int(value)
            for key, value in class_counts.items()
        },
        "validation_method": "Geographic block holdout",
        "validation_accuracy": round(accuracy, 4),
        "validation_roc_auc": round(auc, 4),
        "dataset_sha256": dataset_fingerprint(df),
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "limitations": [
            "Validation is an internal geographic holdout, not independent regional validation.",
            "Predictions are not calibrated probabilities.",
            "Model performance depends on the representativeness and quality of verified observations.",
            "Borehole success does not guarantee adequate yield or potable water quality.",
        ],
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Save to a temporary file first. The previous model is preserved if
    # serialization fails.
    temporary_path = output_path.with_suffix(
        output_path.suffix + ".tmp"
    )

    try:
        joblib.dump(artifact, temporary_path)
        os.replace(temporary_path, output_path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()

    print("\nModel training completed.")
    print(f"Model: {output_path}")
    print(f"Verified records: {len(df)}")
    print(f"Spatial validation accuracy: {accuracy:.4f}")
    print(f"Spatial validation ROC-AUC: {auc:.4f}")
    print(f"Dataset SHA-256: {artifact['dataset_sha256']}")
    print(
        "\nImportant: these are internal validation metrics, "
        "not proof of regional predictive performance."
    )

    return output_path, accuracy, auc


def main():
    parser = argparse.ArgumentParser(
        description="Train HydroAI using verified borehole observations."
    )

    parser.add_argument(
        "--output",
        type=Path,
        default=MODEL_OUT_PATH,
    )

    parser.add_argument(
        "--dsn",
        default=DB_DSN,
    )

    args = parser.parse_args()

    train_and_save_model(
        output_path=args.output,
        dsn=args.dsn,
    )


if __name__ == "__main__":
    main()
