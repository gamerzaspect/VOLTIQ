@echo off
setlocal
cd /d "%~dp0"
where java >nul 2>&1 || goto fail
if not exist "backend\target\voltiq-1.0.0.jar" (
  pushd backend
  call mvn package
  if errorlevel 1 goto fail
  popd
)
cd ml-service
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv || python -m venv .venv || goto fail
)
if not exist ".venv\installed.txt" (
  .venv\Scripts\python.exe -m pip install -r requirements.txt || goto fail
  copy /Y requirements.txt .venv\installed.txt >nul
)
set OMP_NUM_THREADS=2
start "VOLTIQ prediction service" .venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8090
cd ..\backend
echo When Spring Boot starts, open http://localhost:8080 in your browser.
java -jar target\voltiq-1.0.0.jar --server.address=127.0.0.1
if errorlevel 1 goto fail
exit /b 0
:fail
echo Setup failed. Check Java 17+, Python 3.12, and Maven for source builds. See README.md.
pause
exit /b 1
