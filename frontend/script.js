"use strict";
const $ = (id) => document.getElementById(id);
const icon = (name) =>
  `<svg class="icon" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => (el.outerHTML = icon(el.dataset.icon)));
$("about").onclick = () => document.querySelector("dialog").showModal();
$("close").onclick = () => document.querySelector("dialog").close();

const metrics = [
  ["voltage", "Voltage", "V", "zap", "#397ef7"],
  ["currentAmps", "Current", "A", "activity", "#8957eb"],
  ["temperature", "Temperature", "°C", "thermometer", "#f47a30"],
  ["capacity", "Capacity", "Ah", "battery-full", "#0ca48a"],
  ["soc", "Charge", "%", "battery", "#70ae18"],
  ["soh", "Health", "%", "heart-pulse", "#148565"],
];
const pages = {
  overview: "Battery overview",
  telemetry: "Live telemetry",
  predict: "AI prediction",
  history: "Prediction history",
};
let page,
  rows = [],
  historyRows = [],
  paused = false,
  loading = false,
  selected = 0,
  chart,
  online = false;
const time = (row) => row.recordedAt.slice(11, 19);
const fixed = (n) => Number(n).toFixed(1);
const text = (id, value) => ($(id).textContent = value);
const limit = () => Number($("window").value);
function error(message = "") {
  text("error", message);
  $("error").hidden = !message;
}
async function request(url, options = {}) {
  const response = await fetch("/api/" + url, {
    signal: AbortSignal.timeout(15000),
    ...options,
  });
  if (!response.ok)
    throw Error(
      response.status === 400
        ? "Check the required values and ranges."
        : response.status === 503
          ? "Prediction unavailable. Start the Python service and try again."
          : "Request failed (" + response.status + "). Please retry.",
    );
  return response.json();
}

$("metrics").innerHTML = metrics
  .slice(0, 4)
  .map(
    ([key, label, unit, symbol, color]) =>
      `<article style="--color:${color}"><div class="label">${icon(symbol)}${label}</div>
  <b id="${key}">—</b><small>${unit}</small><svg class="spark" id="${key}Graph" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"></svg></article>`,
  )
  .join("");
function spark(key, color) {
  const values = rows.map((r) => r[key]);
  const min = Math.min(...values),
    span = Math.max(...values) - min;
  const points = values
    .map((v, i) => [
      (100 * i) / Math.max(1, values.length - 1),
      span ? 35 - (30 * (v - min)) / span : 20,
    ])
    .join(" ");
  $(key + "Graph").innerHTML =
    `<linearGradient id="g${key}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".24"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient>
    <polygon points="0,40 ${points} 100,40" fill="url(#g${key})"/><polyline points="${points}" stroke="${color}" stroke-width="1.7" stroke-linejoin="round" vector-effect="non-scaling-stroke" fill="none"/>`;
}
function trends() {
  const data = rows.slice(-limit());
  const [key, label, unit, , color] = metrics[selected];
  [...$("tabs").children].forEach((btn, i) => {
    btn.classList.toggle("selected", i === selected);
    btn.setAttribute("aria-pressed", i === selected);
  });
  if (!data.length) return;
  if (!chart) {
    const canvas = document.querySelector("canvas");
    chart = new Chart(canvas, {
      type: "line",
      data: {
        datasets: [
          {
            fill: true,
            tension: 0.32,
            pointRadius: 0,
            pointHoverRadius: 5,
            borderWidth: 2.5,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: false } },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { maxTicksLimit: 6, maxRotation: 0, font: { size: 11 } },
          },
          y: {
            border: { display: false },
            ticks: { maxTicksLimit: 6, font: { size: 11 } },
            grid: { color: "#ebefef" },
          },
        },
      },
    });
    let index = 0;
    canvas.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      index = Math.min(
        chart.data.labels.length - 1,
        Math.max(0, index + (e.key === "ArrowRight" ? 1 : -1)),
      );
      chart.tooltip.setActiveElements([{ datasetIndex: 0, index }], {
        x: 0,
        y: 0,
      });
      chart.update();
    };
    canvas.onblur = () => {
      chart.tooltip.setActiveElements([], { x: 0, y: 0 });
      chart.update();
    };
  }
  const gradient = chart.ctx.createLinearGradient(0, 0, 0, 200);
  gradient.addColorStop(0, color + "3d");
  gradient.addColorStop(1, color + "00");
  chart.data.labels = data.map(time);
  Object.assign(chart.data.datasets[0], {
    label: label + " (" + unit + ")",
    data: data.map((r) => +r[key].toFixed(2)),
    borderColor: color,
    backgroundColor: gradient,
  });
  chart.options.scales.y.ticks.callback = (value) => value + " " + unit;
  chart.canvas.setAttribute(
    "aria-label",
    label + " in " + unit + ". Use arrow keys to inspect readings.",
  );
  chart.update();
}
metrics.forEach(([, label], i) => {
  const btn = document.createElement("button");
  btn.textContent = label;
  btn.onclick = () => {
    selected = i;
    trends();
  };
  $("tabs").append(btn);
});
$("window").onchange = trends;
function table(target, headers, values) {
  const table = document.createElement("table");
  const head = table.createTHead().insertRow();
  headers.forEach(
    (h) => (head.appendChild(document.createElement("th")).textContent = h),
  );
  const body = table.createTBody();
  values.forEach((row) => {
    const tr = body.insertRow();
    row.forEach((value) => (tr.insertCell().textContent = value));
  });
  document.querySelector("#" + target + " .scroll").replaceChildren(table);
}
function render() {
  const r = rows.at(-1);
  $("export").disabled = page === "history" ? !historyRows.length : !r;
  if (!r || !["overview", "telemetry"].includes(page)) return;
  text(
    "subtitle",
    "Pack 01   ·   " +
      (paused ? "Paused at " : "Last updated ") +
      time(r) +
      "   ·   5 sec intervals",
  );
  text("soc", Math.round(r.soc));
  $("fill").style.width = r.soc + "%";
  text("available", fixed((r.capacity * r.soc) / 100));
  text("soh", fixed(r.soh) + "%");
  $("arc").setAttribute("stroke-dasharray", r.soh + " 100");
  const alerts = [];
  if (r.temperature >= 38)
    alerts.push("Temperature reached the 38 °C demo threshold.");
  if (r.soh < 85) alerts.push("Health is below the 85% demo threshold.");
  text("condition", condition(r));
  $("condition").classList.toggle("warn", !!alerts.length);
  metrics.slice(0, 4).forEach(([key, , , , color]) => {
    text(key, fixed(r[key]));
    spark(key, color);
  });
  $("diagnostics").innerHTML =
    [
      ["Pack voltage", fixed(r.voltage) + " V"],
      ["Power draw", ((r.voltage * r.currentAmps) / 1000).toFixed(2) + " kW"],
      ["Discharge rate", (r.currentAmps / 60).toFixed(2) + " C"],
      ["Capacity loss", fixed(60 - r.capacity) + " Ah"],
    ]
      .map(([label, v]) => `<div class="between">${label}<b>${v}</b></div>`)
      .join("") +
    `<div class="note ${alerts.length ? "warn" : ""}">${alerts.join(" ") || "No active alerts. Simulated readings are within demo thresholds."}</div>`;
  if (page === "telemetry") {
    text("raw", JSON.stringify(r, null, 2));
    const counts = { Healthy: 0, Warning: 0, Critical: 0 };
    rows.forEach((row) => counts[condition(row)]++);
    text(
      "distribution",
      Object.entries(counts)
        .map(([label, count]) => label + " · " + count)
        .join("    /    "),
    );
    table(
      page,
      ["Server time", ...metrics.map(([, l, u]) => l + " (" + u + ")")],
      rows
        .slice()
        .reverse()
        .map((row) => [time(row), ...metrics.map(([k]) => fixed(row[k]))]),
    );
  }
  trends();
}
function status() {
  text(
    "connection",
    paused ? "Paused" : online ? "Simulation active" : "Offline",
  );
  $("connection").classList.toggle("online", online && !paused);
  $("pause").innerHTML = icon(paused ? "play" : "pause");
  $("pause").setAttribute(
    "aria-label",
    paused ? "Resume updates" : "Pause updates",
  );
}
async function poll() {
  if (loading || paused) return;
  loading = true;
  try {
    const data = await request("battery/history");
    if (!data.length) throw Error("No samples");
    if (paused) return;
    rows = data.reverse();
    online = true;
  } catch {
    online = false;
  } finally {
    loading = false;
    status();
  }
  if (["overview", "telemetry"].includes(page)) {
    error(
      online
        ? ""
        : "Simulator unavailable. Any visible readings are from the last successful update. Retrying…",
    );
    render();
  }
}
$("pause").onclick = () => {
  paused = !paused;
  status();
  render();
  if (!paused) poll();
};

// The sample comes from PACK_01, cycle 100. A cycle is not a five-second sensor reading.
const fields = [
  ["cycle_index", "Cycle number", 1, 200, 100],
  ["soc", "Charge (%)", 35, 96, 74.278],
  ["voltage", "Voltage (V)", 330, 405, 385.994],
  ["rolling_voltage_mean", "5-cycle mean voltage (V)", 330, 405, 377.433],
  ["temperature", "Temperature (°C)", 20, 50, 27.956],
  ["rolling_temperature_mean", "5-cycle mean temp. (°C)", 20, 50, 27.987],
  ["current_amps", "Current (A)", 4, 45, 8.54],
  ["rolling_current_mean", "5-cycle mean current (A)", 4, 45, 11.521],
  ["thermal_stress", "Thermal stress", 0, 1.5, 0],
  ["c_rate", "C-rate (C)", 0, 0.75, 0.1423],
];
const form = document.querySelector("form");
$("fields").innerHTML = fields
  .map(
    ([k, l, min, max, v]) =>
      `<label>${l}<input required type="number" name="${k}" min="${min}" max="${max}" step="${k === "cycle_index" ? 1 : "any"}" value="${v}"></label>`,
  )
  .join("");
function resetResult() {
  text("result", "—");
  text("message", "Run a prediction to save the estimate in History.");
}
for (const key of ["thermal_stress", "c_rate"])
  form.elements[key].readOnly = true;
form.oninput = () => {
  const f = form.elements;
  f.c_rate.value =
    f.current_amps.value === ""
      ? ""
      : (Number(f.current_amps.value) / 60).toFixed(4);
  f.thermal_stress.value =
    f.temperature.value === ""
      ? ""
      : (Math.max(0, (Number(f.temperature.value) - 30) / 15) ** 1.35).toFixed(
          4,
        );
  resetResult();
};
$("sample").onclick = () => {
  form.reset();
  resetResult();
};
form.onsubmit = async (event) => {
  event.preventDefault();
  const inputs = Object.fromEntries(
    [...new FormData(form)].map(([key, v]) => [key, Number(v)]),
  );
  const controls = [...form.elements, $("sample")];
  controls.forEach((el) => (el.disabled = true));
  text("message", "Estimating health…");
  text("result", "—");
  try {
    const result = await request("ai/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(inputs),
    });
    text("result", result.predicted_soh.toFixed(2) + "%");
    if (innerWidth <= 840) $("result").scrollIntoView({ block: "center" });
    text("message", "Saved to history. " + result.warning);
    if (page === "history") loadHistory();
  } catch (e) {
    text("message", e.message);
    if (innerWidth <= 840) $("message").scrollIntoView({ block: "center" });
  } finally {
    controls.forEach((el) => (el.disabled = false));
  }
};
async function loadHistory() {
  $("csv").disabled = $("export").disabled = true;
  const list = document.querySelector("#history .scroll");
  list.textContent = "Loading…";
  try {
    historyRows = await request("ai/history");
    if (page !== "history") return;
    if (!historyRows.length) {
      list.textContent =
        "No predictions yet. Run an AI prediction to create your first entry.";
      return;
    }
    table(
      "history",
      ["Saved", "Cycle", "Voltage", "Current", "Temp.", "Charge", "AI health"],
      historyRows.map(({ created, inputs: i, soh }) => [
        new Date(created).toLocaleString(),
        i.cycle_index,
        i.voltage + " V",
        i.current_amps + " A",
        i.temperature + " °C",
        i.soc + "%",
        soh + "%",
      ]),
    );
    $("csv").disabled = $("export").disabled = false;
  } catch {
    list.textContent = "Could not load predictions. ";
    const retry = document.createElement("button");
    retry.textContent = "Retry";
    retry.onclick = loadHistory;
    list.append(retry);
  }
}
function download(content, type, extension) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "VOLTIQ-" + page + "-" + Date.now() + "." + extension;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
$("csv").onclick = () => {
  const values = [
    ["saved_utc", ...fields.map((f) => f[0]), "predicted_soh", "data_type"],
    ...historyRows.map((r) => [
      r.created,
      ...fields.map(([k]) => r.inputs[k]),
      r.soh,
      "SYNTHETIC_DEMO",
    ]),
  ];
  download(values.map((row) => row.join(",")).join("\r\n"), "text/csv", "csv");
};
$("export").onclick = () => {
  const history = page === "history";
  const title = history ? "AI prediction history" : "Pack 01 · Telemetry";
  const headers = history
    ? [
        "Saved (UTC)",
        "Cycle",
        "Voltage (V)",
        "Current (A)",
        "Temp (°C)",
        "Charge (%)",
        "AI health (%)",
      ]
    : ["Server time", ...metrics.map(([, l, u]) => l + " (" + u + ")")];
  const values = history
    ? historyRows.map(({ created, inputs: i, soh }) => [
        created,
        i.cycle_index,
        i.voltage,
        i.current_amps,
        i.temperature,
        i.soc,
        soh,
      ])
    : rows
        .slice()
        .reverse()
        .map((r) => [
          r.recordedAt.slice(0, 19).replace("T", " "),
          ...metrics.map(([k]) => fixed(r[k])),
        ]);
  const report = document.createElement("table");
  [headers, ...values].forEach((row) => {
    const tr = report.insertRow();
    row.forEach((v) => (tr.insertCell().textContent = v));
  });
  download(
    `<!doctype html><meta charset="utf-8"><title>VOLTIQ · ${title}</title>
  <style>body{font:14px system-ui;margin:4%}table{border-collapse:collapse;width:100%}td{padding:8px;border-bottom:1px solid #ddd}tr:first-child{background:#dcfaab;font-weight:bold}tr{break-inside:avoid}</style>
  <h1>VOLTIQ · ${title}</h1><p>Synthetic educational data only. Do not use for real battery decisions.</p>
  <p>${history ? "AI estimates from manually supplied cycle inputs." : "Health = simulated capacity / 60 Ah × 100. Latest readings first."}</p>${report.outerHTML}`,
    "text/html",
    "html",
  );
};
function route() {
  const hash = location.hash.slice(1);
  const key =
    hash === "ai" ? "predict" : hash === "health" ? "telemetry" : hash;
  if (hash === "health") selected = 5;
  page = Object.hasOwn(pages, key) ? key : "overview";
  Object.keys(pages).forEach((id) => ($(id).hidden = id !== page));
  document.querySelectorAll("nav a").forEach((a) => {
    const active = a.hash === "#" + page;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  text("title", pages[page]);
  document.title = pages[page] + " · VOLTIQ";
  $("monitor").hidden = !["overview", "telemetry"].includes(page);
  $("new").hidden = $("export").hidden = page === "predict";
  text(
    "subtitle",
    page === "predict"
      ? "Synthetic demo · Gradient boosting"
      : page === "history"
        ? "Latest 100 estimates · Shared demo history"
        : "Waiting for simulated readings…",
  );
  error();
  if (page === "history") loadHistory();
  else if (page !== "predict") {
    render();
    poll();
  }
  window.scrollTo(0, 0);
}
window.onhashchange = route;
route();
poll();
setInterval(poll, 5000);

function condition(r) {
  return r.temperature >= 45 || r.soh < 70
    ? "Critical"
    : r.temperature >= 38 || r.soh < 85
      ? "Warning"
      : "Healthy";
}
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("raw").textContent);
    text("copy", "Copied");
  } catch {
    text("copy", "Select the JSON above to copy manually");
  }
  setTimeout(() => text("copy", "Copy JSON"), 3000);
};
$("refresh").onclick = async () => {
  paused = false;
  $("refresh").disabled = true;
  await poll();
  $("refresh").disabled = false;
};
