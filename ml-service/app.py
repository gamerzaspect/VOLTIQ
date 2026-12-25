
from pathlib import Path

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "artifacts" / "soh_model.joblib"
METRICS_PATH = BASE_DIR / "artifacts" / "metrics.json"

app = FastAPI(
    title="VOLTIQ AI Battery Health API",
    description="Synthetic demonstration battery SOH prediction service",
    version="1.0.0"
)

model = joblib.load(MODEL_PATH)


class BatteryInput(BaseModel):
    cycle_index: int = Field(gt=0)
    voltage: float
    current_amps: float
    temperature: float
    soc: float
    thermal_stress: float
    c_rate: float
    rolling_voltage_mean: float
    rolling_temperature_mean: float
    rolling_current_mean: float


@app.get("/")
def home():
    return {
        "message": "VOLTIQ AI Prediction API is running",
        "model": "Gradient Boosting",
        "data_type": "SYNTHETIC_DEMO"
    }


@app.get("/health")
def health():
    return {"status": "healthy", "model_loaded": True}


@app.post("/predict")
def predict(data: BatteryInput):
    try:
        features = np.array([[
            data.cycle_index,
            data.voltage,
            data.current_amps,
            data.temperature,
            data.soc,
            data.thermal_stress,
            data.c_rate,
            data.rolling_voltage_mean,
            data.rolling_temperature_mean,
            data.rolling_current_mean
        ]])

        prediction = float(model.predict(features)[0])
        prediction = float(np.clip(prediction, 0, 100))

        return {
            "predicted_soh": round(prediction, 2),
            "data_type": "SYNTHETIC_DEMO",
            "warning": "Educational demonstration only. Not validated for real EV battery safety decisions."
        }

    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))
