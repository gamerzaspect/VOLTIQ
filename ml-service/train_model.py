
import json
from pathlib import Path
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd

from sklearn.base import clone
from sklearn.model_selection import GroupKFold, GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import Ridge
from sklearn.ensemble import (
    RandomForestRegressor,
    HistGradientBoostingRegressor
)
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score


BASE_DIR = Path(__file__).resolve().parent
DATA_PATH = BASE_DIR / "data" / "demo_battery_aging.csv"
ARTIFACT_DIR = BASE_DIR / "artifacts"

RANDOM_STATE = 42
TARGET = "soh"

FEATURES = [
    "cycle_index",
    "voltage",
    "current_amps",
    "temperature",
    "soc",
    "thermal_stress",
    "c_rate",
    "rolling_voltage_mean",
    "rolling_temperature_mean",
    "rolling_current_mean"
]


def main():
    print("\nVOLTIQ - Battery SOH ML Training")
    print("=" * 50)

    if not DATA_PATH.exists():
        raise FileNotFoundError(f"Dataset not found: {DATA_PATH}")

    df = pd.read_csv(DATA_PATH)

    required = FEATURES + [TARGET, "pack_id"]
    missing = [col for col in required if col not in df.columns]

    if missing:
        raise ValueError(f"Missing columns: {missing}")

    if df[required].isnull().any().any():
        raise ValueError("Dataset contains missing values.")

    X = df[FEATURES]
    y = df[TARGET]
    groups = df["pack_id"]

    # Hold out entire battery packs for final testing.
    splitter = GroupShuffleSplit(
        n_splits=1,
        test_size=0.25,
        random_state=RANDOM_STATE
    )

    train_idx, test_idx = next(
        splitter.split(X, y, groups)
    )

    X_train = X.iloc[train_idx]
    X_test = X.iloc[test_idx]
    y_train = y.iloc[train_idx]
    y_test = y.iloc[test_idx]
    train_groups = groups.iloc[train_idx]
    test_groups = groups.iloc[test_idx]

    models = {
        "Ridge Regression": Pipeline([
            ("scaler", StandardScaler()),
            ("model", Ridge(alpha=1.0))
        ]),

        "Random Forest": RandomForestRegressor(
            n_estimators=250,
            max_depth=12,
            min_samples_leaf=2,
            random_state=RANDOM_STATE,
            n_jobs=-1
        ),

        "Gradient Boosting": HistGradientBoostingRegressor(
            max_iter=200,
            learning_rate=0.08,
            max_leaf_nodes=15,
            l2_regularization=1.0,
            random_state=RANDOM_STATE
        )
    }

    # Cross-validation only on training packs.
    unique_packs = train_groups.nunique()
    cv = GroupKFold(n_splits=min(5, unique_packs))

    results = []

    print(f"\nTotal samples: {len(df)}")
    print(f"Training samples: {len(X_train)}")
    print(f"Testing samples: {len(X_test)}")
    print(f"Held-out packs: {sorted(test_groups.unique())}")

    print("\nCross-validation results")
    print("-" * 50)

    for name, model in models.items():
        fold_rmse = []
        fold_mae = []

        for train_fold, val_fold in cv.split(
            X_train, y_train, train_groups
        ):
            fitted = clone(model)

            fitted.fit(
                X_train.iloc[train_fold],
                y_train.iloc[train_fold]
            )

            predictions = fitted.predict(
                X_train.iloc[val_fold]
            )

            rmse = np.sqrt(
                mean_squared_error(
                    y_train.iloc[val_fold], predictions
                )
            )

            mae = mean_absolute_error(
                y_train.iloc[val_fold], predictions
            )

            fold_rmse.append(float(rmse))
            fold_mae.append(float(mae))

        results.append({
            "name": name,
            "model": model,
            "cv_rmse": float(np.mean(fold_rmse)),
            "cv_mae": float(np.mean(fold_mae))
        })

        print(
            f"{name}: "
            f"RMSE={np.mean(fold_rmse):.4f}, "
            f"MAE={np.mean(fold_mae):.4f}"
        )

    # Choose using training cross-validation only.
    best = min(results, key=lambda item: item["cv_rmse"])

    final_model = clone(best["model"])
    final_model.fit(X_train, y_train)

    # Evaluate once on unseen battery packs.
    predictions = final_model.predict(X_test)

    test_rmse = float(
        np.sqrt(mean_squared_error(y_test, predictions))
    )

    test_mae = float(
        mean_absolute_error(y_test, predictions)
    )

    test_r2 = float(r2_score(y_test, predictions))

    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

    model_path = ARTIFACT_DIR / "soh_model.joblib"
    metrics_path = ARTIFACT_DIR / "metrics.json"

    joblib.dump(final_model, model_path)

    metrics = {
        "model_name": best["name"],
        "data_source": "SYNTHETIC_DEMO",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "sample_count": int(len(df)),
        "feature_names": FEATURES,
        "target": TARGET,
        "cross_validation": [
            {
                "model": item["name"],
                "mean_rmse": item["cv_rmse"],
                "mean_mae": item["cv_mae"]
            }
            for item in results
        ],
        "held_out_pack_ids": sorted(
            str(pack) for pack in test_groups.unique()
        ),
        "test_metrics": {
            "rmse": test_rmse,
            "mae": test_mae,
            "r2": test_r2
        },
        "warning": (
            "Synthetic educational data only. "
            "Results do not establish real-world battery prediction accuracy."
        )
    }

    with open(metrics_path, "w", encoding="utf-8") as file:
        json.dump(metrics, file, indent=4)

    print("\nSelected model:", best["name"])
    print("\nUnseen-pack test results")
    print("-" * 50)
    print(f"RMSE: {test_rmse:.4f}")
    print(f"MAE:  {test_mae:.4f}")
    print(f"R2:   {test_r2:.4f}")

    print("\nSaved model:", model_path)
    print("Saved metrics:", metrics_path)
    print("\nTraining completed successfully!")


if __name__ == "__main__":
    main()
