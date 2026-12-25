
from pathlib import Path

import joblib
import pandas as pd
import json
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, ConfigDict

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
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    cycle_index: int = Field(ge=1, le=200)
    voltage: float = Field(ge=330, le=405)
    current_amps: float = Field(ge=4, le=45)
    temperature: float = Field(ge=20, le=50)
    soc: float = Field(ge=35, le=96)
    thermal_stress: float = Field(ge=0, le=1.5)
    c_rate: float = Field(ge=0, le=0.75)
    rolling_voltage_mean: float = Field(ge=330, le=405)
    rolling_temperature_mean: float = Field(ge=20, le=50)
    rolling_current_mean: float = Field(ge=4, le=45)


metadata = json.loads(METRICS_PATH.read_text())
columns = metadata["feature_names"]
if list(model.feature_names_in_) != columns or set(columns) != set(BatteryInput.model_fields):
    raise RuntimeError("Model and input schema differ. Retrain before serving.")


@app.get("/")
def home():
    return {
        "message": "VOLTIQ AI Prediction API is running",
        "model": metadata["model_name"],
        "data_type": "SYNTHETIC_DEMO"
    }


@app.get("/health")
def health():
    return {"status": "healthy", "model_loaded": True}


@app.post("/predict")
def predict(data: BatteryInput):
    features = pd.DataFrame([data.model_dump()], columns=columns)
    prediction = float(model.predict(features)[0])
    if not 0 <= prediction <= 100:
        raise HTTPException(502, "Prediction outside SOH range")
    return {
        "predicted_soh": round(prediction, 2),
        "data_type": "SYNTHETIC_DEMO",
        "warning": "Educational demonstration only. Not validated for real EV battery safety decisions."
    }
