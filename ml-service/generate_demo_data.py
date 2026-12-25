"""
VOLTIQ — Synthetic EV Battery Aging Dataset Generator (Educational Demo Data)
=============================================================================

IMPORTANT DISCLAIMER:
    This script generates SYNTHETIC educational data for demonstrating an
    AI/ML State of Health (SOH) regression workflow inside the VOLTIQ project.
    It does NOT represent real-world EV battery measurements and MUST NOT be
    used for real battery safety, warranty, or BMS engineering decisions.

Synthetic Degradation Assumptions:
    1. Pack architecture:
       - 12 simulated EV battery packs (PACK_01 .. PACK_12), each tracked
         chronologically across 200 charging/operating cycles (2,400 samples).
       - Fixed nominal pack capacity is 60.0 Ah (matches VOLTIQ's existing
         HealthPredictionService nominal pack constant). Raw degraded capacity
         is intentionally NOT included as a column or input feature to avoid
         trivial target leakage (SOH = capacity / 60 * 100).

    2. Operating profiles:
       - Packs are grouped into three duty profiles so downstream ML models
         can generalize across unseen packs (grouped train/test split):
           * gentle  (4 packs): cooler ambient temps, light current draw
           * normal  (4 packs): moderate ambient temps, mixed current draw
           * heavy   (4 packs): warmer ambient temps, higher current draw

    3. Physical correlations simulated:
       - C-rate: current_amps / 60.0 Ah (uses fixed nominal rating only).
       - Joule self-heating: higher current draw raises cell temperature
         above the pack's ambient baseline; aging increases internal resistance
         slightly, adding minor extra heating over time.
       - Thermal stress: nonlinear excess-heat factor above 30 °C:
             thermal_stress = (max(0, temperature - 30.0) / 15.0) ** 1.35
         Zero below 30 °C, ~0.43 at 38 °C, ~1.00 at 45 °C.
       - Pack voltage: open-circuit voltage trend from SOC (~334 V to ~400 V),
         minus ohmic sag (current_amps * internal_resistance) where internal
         resistance grows gradually as SOH declines, plus sensor noise.

    4. Progressive SOH fade model:
       - Each pack begins near 98.8% – 100.0% SOH at cycle 1.
       - Per-cycle capacity fade combines:
           * calendar/cycle baseline fade (proportional to cycle progress)
           * thermal aging acceleration (driven by thermal_stress)
           * load/rate stress (driven by c_rate ** 1.4)
           * high-SOC stress (mild penalty when SOC > 80%)
           * mild late-life knee acceleration once SOH drops below ~85%
           * pack-to-pack manufacturing variance
       - Small zero-mean measurement noise is added on top of the monotonic
         true SOH curve so the data resembles noisy telemetry while keeping
         degradation clearly progressive over cycles.

    5. Rolling features:
       - rolling_voltage_mean, rolling_temperature_mean, and
         rolling_current_mean use a 5-cycle trailing window computed strictly
         chronologically WITHIN each pack_id (no cross-pack leakage).
"""

from pathlib import Path
import numpy as np
import pandas as pd

# Reproducible configuration
RANDOM_SEED = 42
NOMINAL_CAPACITY_AH = 60.0
NUM_PACKS = 12
CYCLES_PER_PACK = 200
ROLLING_WINDOW = 5

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUTPUT_CSV = DATA_DIR / "demo_battery_aging.csv"

REQUIRED_COLUMNS = [
    "pack_id",
    "cycle_index",
    "voltage",
    "current_amps",
    "temperature",
    "soc",
    "thermal_stress",
    "c_rate",
    "rolling_voltage_mean",
    "rolling_temperature_mean",
    "rolling_current_mean",
    "soh",
]

# Duty profiles for pack diversity (4 packs each)
PROFILE_SPECS = {
    "gentle": {
        "ambient_range": (24.0, 28.5),
        "current_range": (7.0, 17.5),
        "soc_mean_range": (62.0, 74.0),
        "fade_multiplier_range": (0.82, 0.96),
    },
    "normal": {
        "ambient_range": (28.5, 34.0),
        "current_range": (12.0, 26.5),
        "soc_mean_range": (65.0, 80.0),
        "fade_multiplier_range": (0.98, 1.15),
    },
    "heavy": {
        "ambient_range": (33.0, 39.5),
        "current_range": (20.0, 37.5),
        "soc_mean_range": (72.0, 86.0),
        "fade_multiplier_range": (1.18, 1.40),
    },
}


def assign_pack_profiles() -> list[str]:
    """Interleave gentle/normal/heavy profiles across PACK_01..PACK_12."""
    order = ["gentle", "normal", "heavy"]
    return [order[i % len(order)] for i in range(NUM_PACKS)]


def generate_pack_data(rng: np.random.Generator, pack_num: int, profile_name: str) -> pd.DataFrame:
    """Simulate a single battery pack chronologically across CYCLES_PER_PACK cycles."""
    spec = PROFILE_SPECS[profile_name]
    pack_id = f"PACK_{pack_num:02d}"

    ambient_base = rng.uniform(*spec["ambient_range"])
    current_low, current_high = spec["current_range"]
    soc_center = rng.uniform(*spec["soc_mean_range"])
    mfg_fade_mult = rng.uniform(*spec["fade_multiplier_range"])
    base_resistance = rng.uniform(0.11, 0.16)  # Ohms (pack-level equivalent)

    # Initial true SOH close to new pack (98.8% - 100.0%)
    true_soh = rng.uniform(98.8, 100.0)
    rows: list[dict] = []

    for cycle in range(1, CYCLES_PER_PACK + 1):
        # Smooth seasonal/usage drift layered with cycle-to-cycle variation
        usage_wave = np.sin(cycle / 19.0 + pack_num * 0.7)

        # State of charge (%) stays in VOLTIQ operating envelope [35, 96]
        soc = float(
            np.clip(
                soc_center + 11.0 * usage_wave + rng.normal(0.0, 6.5),
                35.0,
                96.0,
            )
        )

        # Current draw (A) varies around profile midpoint with load spikes
        current_mid = 0.5 * (current_low + current_high)
        current_span = 0.5 * (current_high - current_low)
        current_amps = float(
            np.clip(
                current_mid + 0.55 * current_span * np.cos(cycle / 14.0 + pack_num) + rng.normal(0.0, current_span * 0.45),
                4.0,
                45.0,
            )
        )

        # C-rate uses fixed nominal pack capacity (60.0 Ah), never raw degraded capacity
        c_rate = float(current_amps / NOMINAL_CAPACITY_AH)

        # Internal resistance grows gradually as true SOH degrades
        soh_loss_fraction = max(0.0, (100.0 - true_soh) / 100.0)
        internal_resistance = base_resistance * (1.0 + 1.85 * soh_loss_fraction)

        # Cell/pack temperature (°C): ambient + Joule heating + aging heat + sensor noise
        joule_heating = 0.0042 * (current_amps ** 2)
        aging_heating = 8.0 * soh_loss_fraction
        temperature = float(
            np.clip(
                ambient_base + 1.8 * usage_wave + joule_heating + aging_heating + rng.normal(0.0, 1.35),
                20.0,
                50.0,
            )
        )

        # Smooth nonlinear thermal stress index above 30 °C
        thermal_stress = float((max(0.0, temperature - 30.0) / 15.0) ** 1.35)

        # Pack voltage (V): SOC open-circuit curve - ohmic sag under load + noise
        ocv = 338.0 + (soc / 100.0) * 63.0
        sag = current_amps * internal_resistance
        voltage = float(np.clip(ocv - sag + rng.normal(0.0, 1.4), 330.0, 405.0))

        # Per-cycle SOH degradation increment (strictly non-negative for monotonic true_soh)
        cycle_base_fade = 0.032 + 0.014 * (cycle / CYCLES_PER_PACK)
        thermal_fade = 0.058 * thermal_stress
        load_fade = 0.055 * (c_rate ** 1.4)
        high_soc_fade = 0.014 * max(0.0, (soc - 80.0) / 16.0)
        knee_mult = 1.0 + 0.35 * max(0.0, (85.0 - true_soh) / 20.0)

        delta_soh = (cycle_base_fade + thermal_fade + load_fade + high_soc_fade) * mfg_fade_mult * knee_mult
        delta_soh *= rng.uniform(0.90, 1.10)  # small stochastic aging variability

        # Apply fade from cycle 2 onward so cycle 1 starts fresh
        if cycle > 1:
            true_soh = max(60.0, true_soh - delta_soh)

        # Add small realistic BMS estimation noise while keeping SOH in [0, 100]
        observed_soh = float(np.clip(true_soh + rng.normal(0.0, 0.22), 60.0, 100.0))

        rows.append(
            {
                "pack_id": pack_id,
                "cycle_index": cycle,
                "voltage": round(voltage, 3),
                "current_amps": round(current_amps, 3),
                "temperature": round(temperature, 3),
                "soc": round(soc, 3),
                "thermal_stress": round(thermal_stress, 4),
                "c_rate": round(c_rate, 4),
                "soh": round(observed_soh, 3),
            }
        )

    df = pd.DataFrame(rows).sort_values("cycle_index").reset_index(drop=True)

    # Trailing chronological rolling averages computed strictly within this pack
    df["rolling_voltage_mean"] = (
        df["voltage"].rolling(window=ROLLING_WINDOW, min_periods=1).mean().round(3)
    )
    df["rolling_temperature_mean"] = (
        df["temperature"].rolling(window=ROLLING_WINDOW, min_periods=1).mean().round(3)
    )
    df["rolling_current_mean"] = (
        df["current_amps"].rolling(window=ROLLING_WINDOW, min_periods=1).mean().round(3)
    )

    return df[REQUIRED_COLUMNS]


def build_dataset() -> pd.DataFrame:
    """Generate the full multi-pack dataset deterministically."""
    rng = np.random.default_rng(RANDOM_SEED)
    profiles = assign_pack_profiles()
    pack_frames = [
        generate_pack_data(rng, pack_num=i + 1, profile_name=profile)
        for i, profile in enumerate(profiles)
    ]
    full_df = pd.concat(pack_frames, ignore_index=True)
    return full_df[REQUIRED_COLUMNS]


def validate_and_report(df: pd.DataFrame, output_path: Path) -> None:
    """Verify dataset integrity and print summary diagnostics."""
    assert list(df.columns) == REQUIRED_COLUMNS, f"Unexpected columns: {list(df.columns)}"
    assert df.isna().sum().sum() == 0, "Dataset contains missing values!"
    assert (df["soh"] >= 0.0).all() and (df["soh"] <= 100.0).all(), "SOH out of [0, 100] range!"
    assert not df.duplicated(subset=["pack_id", "cycle_index"]).any(), "Duplicate (pack_id, cycle_index)!"

    # Verify chronological ordering and progressive SOH drop within every pack
    for pack_id, grp in df.groupby("pack_id", sort=False):
        assert grp["cycle_index"].is_monotonic_increasing, f"{pack_id} not chronological!"
        start_mean = grp["soh"].head(5).mean()
        end_mean = grp["soh"].tail(5).mean()
        assert end_mean < start_mean, f"{pack_id} did not degrade progressively!"

    print("=== VOLTIQ Synthetic Battery Aging Dataset Generated ===")
    print(f"Disclaimer  : SYNTHETIC EDUCATIONAL DATA (not real EV measurements)")
    print(f"Output file : {output_path}")
    print(f"Random seed : {RANDOM_SEED}")
    print(f"Samples     : {len(df)}")
    print(f"Packs       : {df['pack_id'].nunique()} ({CYCLES_PER_PACK} cycles each)")
    print(f"Columns     : {', '.join(df.columns)}")
    print(f"Null values : {int(df.isna().sum().sum())}")
    print(
        f"SOH range   : {df['soh'].min():.3f}% to {df['soh'].max():.3f}% "
        f"(mean {df['soh'].mean():.3f}%)"
    )
    print("\nFeature ranges:")
    for col in [
        "voltage",
        "current_amps",
        "temperature",
        "soc",
        "thermal_stress",
        "c_rate",
        "rolling_voltage_mean",
        "rolling_temperature_mean",
        "rolling_current_mean",
    ]:
        print(f"  - {col:<24}: min={df[col].min():8.3f}  max={df[col].max():8.3f}  mean={df[col].mean():8.3f}")

    print("\nPer-pack degradation check (first 5 vs last 5 cycles avg SOH):")
    for pack_id, grp in df.groupby("pack_id", sort=False):
        start_avg = grp["soh"].head(5).mean()
        end_avg = grp["soh"].tail(5).mean()
        drop = start_avg - end_avg
        print(
            f"  - {pack_id}: start={start_avg:6.2f}%  end={end_avg:6.2f}%  "
            f"drop={drop:5.2f}%  avg_temp={grp['temperature'].mean():5.2f}C  "
            f"avg_curr={grp['current_amps'].mean():5.2f}A"
        )


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    df = build_dataset()
    df.to_csv(OUTPUT_CSV, index=False)
    validate_and_report(df, OUTPUT_CSV)


if __name__ == "__main__":
    main()
