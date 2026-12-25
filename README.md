# VOLTIQ — EV Battery Intelligence System

A college-project demonstration of an IoT-style EV battery monitoring dashboard.
Sensor readings are simulated in Java; this is not connected to a real battery and
must not be used for real battery safety decisions.

## Requirements
- Java JDK 17+
- Maven 3.8+
- Python 3 (only for the simple frontend web server)

## Run on Windows
1. Extract the ZIP.
2. Open the `VOLTIQ` folder in Antigravity.
3. In a terminal:
   ```powershell
   cd backend
   mvn spring-boot:run
   ```
4. Open a second terminal, from the project root:
   ```powershell
   cd frontend
   python -m http.server 5500
   ```
5. Visit http://localhost:5500

Backend: http://localhost:8080
API endpoints:
- GET /api/battery/dashboard
- GET /api/battery/current
- GET /api/battery/history

The dashboard polls the backend every five seconds. The default database is H2
in-memory, so sample history resets when the application restarts.
