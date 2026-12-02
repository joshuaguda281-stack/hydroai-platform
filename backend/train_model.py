import os
from pathlib import Path
from typing import List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
import psycopg2
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline

try:
    from xgboost import XGBClassifier
except ImportError:
    XGBClassifier = None

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
)
MODEL_OUT_PATH = Path(
    os.getenv(
        "HYDROAI_MODEL_PATH",
        os.path.expanduser("~/hydroai-platform/backend/models/groundwater_xgb.joblib"),
    )
)
SEARCH_RADIUS_M = float(os.getenv("HYDROAI_SEARCH_RADIUS_M", "10000"))

FEATURE_COLUMNS: List[str] = [
    "latitude",
    "longitude",
    "slope_deg",
    "nearest_fault_m",
    "neighbor_count",
    "neighbor_success_rate",
    "neighbor_median_depth_m",
    "high_fluoride_neighbor_pct",
]


def _synthetic_slope_deg(lat: float, lon: float) -> float:
    val = 2.0 + 9.5 * abs(np.sin(lat * 4.7) * np.cos(lon * 3.9))
    return round(float(val), 2)


def load_training_dataframe_from_postgis(
    dsn: str = DB_DSN, radius_m: float = SEARCH_RADIUS_M
) -> Optional[pd.DataFrame]:
    """Build feature rows from PostGIS boreholes & fault_lines if enough records exist."""
    try:
        with psycopg2.connect(dsn, connect_timeout=3) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_name = 'boreholes';
                    """
                )
                cols = {r[0] for r in cur.fetchall()}
                if "is_successful" not in cols or "geom" not in cols:
                    return None

                has_fluoride = "high_fluoride" in cols
                has_depth = "total_depth_m" in cols

                fluoride_expr = "high_fluoride" if has_fluoride else "FALSE"
                depth_expr = "total_depth_m" if has_depth else "150.0"

                cur.execute(
                    f"""
                    SELECT
                        b.id,
                        ST_Y(b.geom::geometry) AS latitude,
                        ST_X(b.geom::geometry) AS longitude,
                        COALESCE(b.is_successful, TRUE) AS is_successful,
                        COALESCE({depth_expr}, 150.0) AS total_depth_m,
                        COALESCE({fluoride_expr}, FALSE) AS high_fluoride
                    FROM boreholes b
                    WHERE b.geom IS NOT NULL;
                    """
                )
                rows = cur.fetchall()
                if len(rows) < 12:
                    return None

                records = []
                for bh_id, lat, lon, is_succ, depth_m, hi_fl in rows:
                    lat_f = float(lat)
                    lon_f = float(lon)

                    cur.execute(
                        """
                        SELECT ST_Distance(
                            geom::geography,
                            ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                        ) AS dist_m
                        FROM fault_lines
                        ORDER BY dist_m ASC
                        LIMIT 1;
                        """,
                        (lon_f, lat_f),
                    )
                    f_row = cur.fetchone()
                    nearest_fault_m = (
                        float(f_row[0])
                        if f_row and f_row[0] is not None
                        else 5000.0
                    )

                    cur.execute(
                        f"""
                        SELECT
                            COUNT(*) AS cnt,
                            AVG(CASE WHEN COALESCE(is_successful, TRUE) THEN 1.0 ELSE 0.0 END) AS succ_rate,
                            PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY COALESCE({depth_expr}, 150.0)) AS med_depth,
                            AVG(CASE WHEN COALESCE({fluoride_expr}, FALSE) THEN 100.0 ELSE 0.0 END) AS fl_pct
                        FROM boreholes
                        WHERE id <> %s
                          AND geom IS NOT NULL
                          AND ST_DWithin(
                              geom::geography,
                              ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                              %s
                          );
                        """,
                        (bh_id, lon_f, lat_f, radius_m),
                    )
                    n_row = cur.fetchone()
                    cnt = int(n_row[0] or 0) if n_row else 0
                    succ_rate = (
                        float(n_row[1])
                        if (n_row and n_row[1] is not None and cnt > 0)
                        else 0.65
                    )
                    med_depth = (
                        float(n_row[2])
                        if (n_row and n_row[2] is not None and cnt > 0)
                        else float(depth_m)
                    )
                    fl_pct = (
                        float(n_row[3])
                        if (n_row and n_row[3] is not None and cnt > 0)
                        else 25.0
                    )

                    records.append(
                        {
                            "latitude": lat_f,
                            "longitude": lon_f,
                            "slope_deg": _synthetic_slope_deg(lat_f, lon_f),
                            "nearest_fault_m": nearest_fault_m,
                            "neighbor_count": float(cnt),
                            "neighbor_success_rate": succ_rate,
                            "neighbor_median_depth_m": med_depth,
                            "high_fluoride_neighbor_pct": fl_pct,
                            "target": 1 if bool(is_succ) else 0,
                        }
                    )

                return pd.DataFrame(records)
    except Exception:
        return None


def generate_hydrogeological_training_data(
    n_samples: int = 2400, seed: int = 42
) -> pd.DataFrame:
    """Generate realistic synthetic borehole siting rows across East/Southern Africa & general basins."""
    rng = np.random.default_rng(seed)

    # Mix inland, rift/faulted, lake-basin, and coastal/hilly coordinates
    lat = rng.uniform(-5.5, 2.5, size=n_samples)
    lon = rng.uniform(31.5, 41.5, size=n_samples)
    slope_deg = np.clip(rng.gamma(shape=2.2, scale=3.2, size=n_samples), 0.2, 32.0)
    nearest_fault_m = np.clip(
        rng.exponential(scale=4200.0, size=n_samples), 80.0, 25000.0
    )
    neighbor_count = rng.integers(0, 18, size=n_samples).astype(float)
    neighbor_success_rate = np.clip(
        rng.beta(a=4.2, b=2.4, size=n_samples), 0.15, 0.95
    )
    neighbor_median_depth_m = np.clip(
        rng.normal(loc=145.0, scale=55.0, size=n_samples), 35.0, 340.0
    )
    high_fluoride_neighbor_pct = np.clip(
        rng.normal(loc=30.0, scale=20.0, size=n_samples), 0.0, 90.0
    )

    # Underlying physical feasibility score (higher near fault zones, moderate slope, strong neighbors)
    fault_bonus = np.where(nearest_fault_m <= 1500.0, 0.75, -0.25 * np.log1p(nearest_fault_m / 2000.0))
    slope_penalty = -0.06 * np.maximum(0.0, slope_deg - 6.0)
    neighbor_signal = 2.2 * (neighbor_success_rate - 0.5) + 0.04 * np.minimum(neighbor_count, 10.0)
    depth_signal = -0.0035 * np.maximum(0.0, neighbor_median_depth_m - 170.0)

    logits = -0.15 + neighbor_signal + fault_bonus + slope_penalty + depth_signal
    probs = 1.0 / (1.0 + np.exp(-logits))
    target = (rng.random(size=n_samples) < probs).astype(int)

    return pd.DataFrame(
        {
            "latitude": lat,
            "longitude": lon,
            "slope_deg": np.round(slope_deg, 2),
            "nearest_fault_m": np.round(nearest_fault_m, 1),
            "neighbor_count": neighbor_count,
            "neighbor_success_rate": np.round(neighbor_success_rate, 3),
            "neighbor_median_depth_m": np.round(neighbor_median_depth_m, 1),
            "high_fluoride_neighbor_pct": np.round(high_fluoride_neighbor_pct, 1),
            "target": target,
        }
    )


def build_classifier_pipeline() -> Pipeline:
    if XGBClassifier is not None:
        estimator = XGBClassifier(
            n_estimators=180,
            max_depth=4,
            learning_rate=0.05,
            subsample=0.85,
            colsample_bytree=0.85,
            eval_metric="logloss",
            random_state=42,
            n_jobs=2,
        )
    else:
        estimator = HistGradientBoostingClassifier(
            max_iter=180,
            learning_rate=0.05,
            max_depth=5,
            random_state=42,
        )

    return Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            ("model", estimator),
        ]
    )


def train_and_save_model(
    output_path: Path = MODEL_OUT_PATH,
    dsn: str = DB_DSN,
    radius_m: float = SEARCH_RADIUS_M,
) -> Tuple[Path, float, Optional[float]]:
    pg_df = load_training_dataframe_from_postgis(dsn=dsn, radius_m=radius_m)
    synth_df = generate_hydrogeological_training_data(n_samples=2400, seed=42)

    if pg_df is not None and len(pg_df) >= 12:
        # Oversample real PostGIS rows slightly alongside synthetic baseline
        combined_df = pd.concat([synth_df, pg_df, pg_df], ignore_index=True)
        data_source_desc = f"PostGIS boreholes ({len(pg_df)} rows) + synthetic hydrogeological dataset"
    else:
        combined_df = synth_df
        data_source_desc = "Synthetic hydrogeological dataset (fewer than 12 PostGIS boreholes found)"

    X = combined_df[FEATURE_COLUMNS]
    y = combined_df["target"].to_numpy(dtype=int)

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=0.2,
        random_state=42,
        stratify=y if len(np.unique(y)) > 1 else None,
    )

    pipeline = build_classifier_pipeline()
    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    acc = float(accuracy_score(y_test, y_pred))
    auc: Optional[float] = None
    if len(np.unique(y_test)) > 1 and hasattr(pipeline, "predict_proba"):
        y_prob = pipeline.predict_proba(X_test)[:, 1]
        auc = float(roc_auc_score(y_test, y_prob))

    output_path.parent.mkdir(parents=True, exist_ok=True)
    artifact = {
        "pipeline": pipeline,
        "feature_columns": FEATURE_COLUMNS,
        "training_source": data_source_desc,
        "validation_accuracy": round(acc, 4),
        "validation_roc_auc": round(auc, 4) if auc is not None else None,
    }
    joblib.dump(artifact, output_path)

    print(f"Saved model artifact to: {output_path}")
    print(f"Training source: {data_source_desc}")
    print(
        f"Validation Accuracy: {acc:.4f}"
        + (f" | ROC-AUC: {auc:.4f}" if auc is not None else "")
    )
    return output_path, acc, auc


if __name__ == "__main__":
    train_and_save_model()