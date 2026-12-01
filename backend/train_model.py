import argparse
import math
import os
from typing import Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
import psycopg2
from sklearn.metrics import accuracy_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

from main import DEM_PATH, DB_DSN, SEARCH_RADIUS_M, extract_slope_deg, spatial_fallback_estimates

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


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def fetch_boreholes_from_db(dsn: str) -> pd.DataFrame:
    query = """
        SELECT
            id,
            site_code,
            ST_Y(geom::geometry) AS latitude,
            ST_X(geom::geometry) AS longitude,
            total_depth_m,
            yield_m3_hr,
            COALESCE(is_successful, FALSE) AS is_successful,
            COALESCE(high_fluoride, FALSE) AS high_fluoride
        FROM boreholes
        WHERE geom IS NOT NULL
        ORDER BY id ASC;
    """
    with psycopg2.connect(dsn, connect_timeout=4) as conn:
        df = pd.read_sql_query(query, conn)
    return df


def fetch_nearest_fault_map(
    coords: List[Tuple[float, float]], dsn: str
) -> Dict[int, Optional[float]]:
    distances: Dict[int, Optional[float]] = {}
    try:
        with psycopg2.connect(dsn, connect_timeout=4) as conn:
            with conn.cursor() as cur:
                for idx, (lat, lon) in enumerate(coords):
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
                        (lon, lat),
                    )
                    row = cur.fetchone()
                    distances[idx] = float(row[0]) if row and row[0] is not None else None
    except Exception:
        for idx, (lat, lon) in enumerate(coords):
            fb = spatial_fallback_estimates(lat, lon)
            distances[idx] = fb["nearest_fault_m"]
    return distances


def build_feature_table(
    df: pd.DataFrame, dsn: str, dem_path: str, radius_m: float
) -> Tuple[pd.DataFrame, np.ndarray]:
    if df.empty:
        raise ValueError("No borehole rows available to build training features.")

    df = df.dropna(subset=["latitude", "longitude"]).reset_index(drop=True)
    coords = list(zip(df["latitude"].astype(float), df["longitude"].astype(float)))
    fault_dists = fetch_nearest_fault_map(coords, dsn)

    rows = []
    for i, row in df.iterrows():
        lat_i = float(row["latitude"])
        lon_i = float(row["longitude"])
        slope_deg, _ = extract_slope_deg(lat_i, lon_i, dem_path)

        fault_m = fault_dists.get(i)
        if fault_m is None:
            fault_m = spatial_fallback_estimates(lat_i, lon_i)["nearest_fault_m"]

        # Leave-one-out neighbors within radius_m
        neighbor_depths = []
        neighbor_success = []
        neighbor_fluoride = []

        for j, other in df.iterrows():
            if i == j:
                continue
            dist_m = haversine_m(lat_i, lon_i, float(other["latitude"]), float(other["longitude"]))
            if dist_m <= radius_m:
                neighbor_success.append(1.0 if bool(other["is_successful"]) else 0.0)
                neighbor_fluoride.append(100.0 if bool(other["high_fluoride"]) else 0.0)
                if pd.notna(other.get("total_depth_m")):
                    neighbor_depths.append(float(other["total_depth_m"]))

        if neighbor_success:
            n_count = len(neighbor_success)
            n_succ_rate = float(np.mean(neighbor_success))
            n_med_depth = float(np.median(neighbor_depths)) if neighbor_depths else 180.0
            n_fluoride_pct = float(np.mean(neighbor_fluoride))
        else:
            fb = spatial_fallback_estimates(lat_i, lon_i)
            n_count = 0
            n_succ_rate = float(fb["neighbor_success_rate"])
            n_med_depth = float(fb["neighbor_median_depth_m"])
            n_fluoride_pct = float(fb["high_fluoride_neighbor_pct"])

        rows.append(
            {
                "latitude": lat_i,
                "longitude": lon_i,
                "slope_deg": float(slope_deg),
                "nearest_fault_m": float(fault_m),
                "neighbor_count": float(n_count),
                "neighbor_success_rate": n_succ_rate,
                "neighbor_median_depth_m": n_med_depth,
                "high_fluoride_neighbor_pct": n_fluoride_pct,
            }
        )

    X = pd.DataFrame(rows)[FEATURE_COLUMNS]
    y = df["is_successful"].astype(int).to_numpy()
    return X, y


def train_and_save(
    csv_fallback: Optional[str],
    dsn: str,
    dem_path: str,
    radius_m: float,
    output_path: str,
) -> None:
    try:
        df = fetch_boreholes_from_db(dsn)
        print(f"Loaded {len(df)} borehole records from PostgreSQL.")
    except Exception as exc:
        if csv_fallback and os.path.exists(csv_fallback):
            df = pd.read_csv(csv_fallback)
            if "is_successful" not in df.columns and "yield_m3_hr" in df.columns:
                df["is_successful"] = pd.to_numeric(df["yield_m3_hr"], errors="coerce") > 0.5
            if "high_fluoride" not in df.columns:
                df["high_fluoride"] = False
            print(f"DB unavailable ({exc}); loaded {len(df)} records from {csv_fallback}.")
        else:
            raise RuntimeError(f"Could not load boreholes from DB and no valid CSV fallback found: {exc}")

    X, y = build_feature_table(df, dsn=dsn, dem_path=dem_path, radius_m=radius_m)

    if len(np.unique(y)) < 2:
        raise ValueError(
            "Training labels must contain both successful (1) and unsuccessful/dry (0) boreholes."
        )

    pos_count = int((y == 1).sum())
    neg_count = int((y == 0).sum())
    scale_pos_weight = neg_count / max(pos_count, 1)

    pipeline = Pipeline(
        [
            ("scaler", StandardScaler()),
            (
                "xgb",
                XGBClassifier(
                    n_estimators=120,
                    max_depth=3,
                    learning_rate=0.05,
                    subsample=0.85,
                    colsample_bytree=0.85,
                    scale_pos_weight=scale_pos_weight,
                    eval_metric="logloss",
                    random_state=42,
                ),
            ),
        ]
    )

    n_splits = min(5, pos_count, neg_count)
    if n_splits >= 2:
        skf = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
        oof_probs = np.zeros(len(y), dtype=float)
        for train_idx, val_idx in skf.split(X, y):
            pipeline.fit(X.iloc[train_idx], y[train_idx])
            oof_probs[val_idx] = pipeline.predict_proba(X.iloc[val_idx])[:, 1]

        oof_preds = (oof_probs >= 0.5).astype(int)
        acc = accuracy_score(y, oof_preds)
        brier = brier_score_loss(y, oof_probs)
        auc = roc_auc_score(y, oof_probs)
        print(
            f"CV ({n_splits}-fold) -> Accuracy: {acc:.3f} | ROC-AUC: {auc:.3f} | Brier Score: {brier:.3f}"
        )
    else:
        print("Fewer than 2 samples per class; fitting model on full dataset without CV split.")

    # Fit final model on all available samples
    pipeline.fit(X, y)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    artifact = {
        "pipeline": pipeline,
        "feature_columns": FEATURE_COLUMNS,
    }
    joblib.dump(artifact, output_path)
    print(f"Saved trained groundwater model to: {output_path}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Train and save an XGBoost groundwater hit-probability model."
    )
    parser.add_argument(
        "--csv-fallback",
        default=os.path.expanduser("~/hydroai-platform/data/boreholes.csv"),
        help="Optional CSV path if PostgreSQL is unreachable",
    )
    parser.add_argument("--dsn", default=DB_DSN, help="PostgreSQL DSN connection string")
    parser.add_argument("--dem", default=DEM_PATH, help="Path to DEM GeoTIFF")
    parser.add_argument(
        "--radius-m",
        type=float,
        default=SEARCH_RADIUS_M,
        help="Neighbor search radius in meters",
    )
    parser.add_argument(
        "--output",
        default=os.path.expanduser("~/hydroai-platform/backend/models/groundwater_xgb.joblib"),
        help="Output path for saved model artifact",
    )
    args = parser.parse_args()

    train_and_save(
        csv_fallback=args.csv_fallback,
        dsn=args.dsn,
        dem_path=args.dem,
        radius_m=args.radius_m,
        output_path=args.output,
    )


if __name__ == "__main__":
    main()