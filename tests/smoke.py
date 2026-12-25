"""Run against a local demo. Adds one sample to prediction history."""
import csv
import json
import os
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = os.getenv("VOLTIQ_URL", "http://127.0.0.1:8080")
DATA = Path(__file__).resolve().parents[1] / "ml-service/data/demo_battery_aging.csv"


def api(path, payload=None):
    req = Request(BASE + "/api/" + path)
    if payload is not None:
        req.data = json.dumps(payload).encode()
        req.add_header("Content-Type", "application/json")
    with urlopen(req, timeout=20) as response:
        return json.load(response)


class DemoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with DATA.open() as source:
            row = next(r for r in csv.DictReader(source)
                       if r["pack_id"] == "PACK_01" and r["cycle_index"] == "100")
        cls.sample = {k: float(v) for k, v in row.items() if k not in ("pack_id", "soh")}
        cls.sample["cycle_index"] = 100

    def test_readings(self):
        data = api("battery/history")
        self.assertTrue(1 <= len(data) <= 30)
        self.assertAlmostEqual(data[0]["soh"], data[0]["capacity"] / 60 * 100)
        self.assertIn("alerts", api("battery/dashboard"))
        self.assertIn("recordedAt", api("battery/current"))

    def test_invalid_values(self):
        missing = self.sample.copy()
        del missing["rolling_voltage_mean"]
        before = api("ai/history")
        for invalid in (missing, dict(self.sample, soc=200), dict(self.sample, cycle_index=1.2)):
            with self.assertRaises(HTTPError) as error:
                api("ai/predict", invalid)
            self.assertEqual(error.exception.code, 400)
        self.assertEqual(before, api("ai/history"))

    def test_prediction(self):
        result = api("ai/predict", self.sample)
        self.assertEqual(result["data_type"], "SYNTHETIC_DEMO")
        self.assertTrue(result["warning"])
        self.assertAlmostEqual(result["predicted_soh"], 95.99, delta=0.05)
        latest = api("ai/history")[0]
        self.assertEqual(latest["inputs"], self.sample)
        self.assertEqual(latest["soh"], result["predicted_soh"])


if __name__ == "__main__":
    unittest.main()
