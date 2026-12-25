# VOLTIQ · EV battery intelligence

A local teaching demo with a Java 17 Spring Boot dashboard, an H2 file database and a Python FastAPI model. **All readings and training data are simulated.** Do not use these estimates for battery safety, vehicle maintenance or warranty decisions.

## Windows quick start

1. Extract the ZIP into a writable folder. Install [Java JDK 17 or 21](https://adoptium.net/) and [Python 3.12](https://www.python.org/downloads/). Enable Python on PATH. A source checkout also needs [Maven 3.9](https://maven.apache.org/install.html) on PATH. The packaged ZIP includes the Java build.
2. Double-click **Start-VOLTIQ.cmd**. The first start needs internet access to install Python dependencies and, for source builds, Maven dependencies. Keep both windows open.
3. When the Java window shows **Started VoltiqApplication**, visit [localhost:8080](http://localhost:8080). If predictions fail, check [the Python health endpoint](http://127.0.0.1:8090/health).
4. Open **AI Prediction**, click **Load sample**, then **Predict battery health**. The included model estimates about 95.99% for this sample. Open **History** to see the saved inputs and result. The CSV includes all ten inputs.
5. To stop, press Ctrl+C in both windows. The next start reuses the database in backend/data. The launcher uses the packaged JAR if present. After editing source run `mvn clean package` in backend before restarting. Reinstall requirements when changing Python dependencies.

## Manual setup

From the repository root, open two terminals. On macOS or Linux, replace `python` with `python3` if necessary.

### Terminal 1 · Python 3.12

```sh
cd ml-service
python -m venv .venv
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# macOS or Linux instead
# source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app:app --host 127.0.0.1 --port 8090
```

### Terminal 2 · JDK 17+ and Maven 3.9

```sh
cd backend
mvn clean package
java -jar target/voltiq-1.0.0.jar --server.address=127.0.0.1
```

Open http://localhost:8080. Spring serves the bundled frontend and API at the same origin. There is no separate frontend server. To change the ML address set MODEL_URL before launching Java. To change the web port add `--server.port=3000` to the Java command.

## What the numbers mean

- The Java simulator generates a new observation every five seconds. Dashboard health is simulated capacity divided by 60 Ah. Available charge is capacity times charge fraction. The rendered battery image is illustrative.
- Telemetry shows the latest 30 readings. Pause freezes the browser view. The server keeps sampling and retains 200 readings. The chart supports pointer, touch and arrow keys. Sample timestamps use server time.
- AI Prediction uses one cycle and up to four previous cycles from the same pack. Five telemetry samples do not represent five cycles. Current divided by 60 gives C-rate. Thermal stress follows the dataset generator. The form computes these two values and the service checks numerical ranges.
- History shows the latest 100 successful predictions across this demo installation. Predictions persist in H2 with their inputs and UTC timestamp. This local demo has shared storage without user accounts. Keep it on a trusted machine and enter only synthetic examples.
- **Export report** downloads standalone HTML. Open it in your browser and use Print → Save as PDF for a PDF copy. History also exports CSV.

## Model and verification

The included model was retrained with scikit-learn 1.8.0 on 2,400 simulated cycles across 12 packs. Grouped cross-validation compares Ridge, Random Forest and histogram gradient boosting. Packs 01, 10 and 11 are held out. Test RMSE is 1.1779 percentage points, MAE 0.8691 points and R² 0.8463. These scores apply only to this synthetic experiment. See ml-service/artifacts/metrics.json for exact features and metrics. To reproduce, run `python generate_demo_data.py` followed by `python train_model.py` inside ml-service with the virtual environment active, then restart Python. Only load trusted model artifacts.

The web app calls GET /api/battery/history, POST /api/ai/predict and GET /api/ai/history. The previous GET /api/battery/current and GET /api/battery/dashboard endpoints remain available. The model expects rolling_voltage_mean, rolling_temperature_mean and rolling_current_mean, replacing three obsolete manual fields.

With both services running, run these from the project root using Python. Each test script adds one example to history. Set VOLTIQ_URL for a nondefault address. Optional browser tests require Playwright and Chromium.

```sh
python tests/smoke.py -v
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

The frontend includes local copies of Chart.js, Lucide icons and Inter. Their licenses are in frontend.
