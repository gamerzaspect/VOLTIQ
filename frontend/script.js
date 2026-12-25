const API = 'http://localhost:8080/api/battery';
const NOMINAL_CAPACITY_AH = 60.0;

const VIEW_META = {
  overview: {
    eyebrow: 'EV BATTERY MANAGEMENT',
    title: 'Battery overview',
    subtitle: 'Real-time intelligence · Simulated IoT telemetry',
    pageTitle: 'VOLTIQ | Battery Overview',
  },
  health: {
    eyebrow: 'DIAGNOSTICS & DEGRADATION',
    title: 'Battery health',
    subtitle: 'Detailed State of Health analysis · 60 Ah nominal model',
    pageTitle: 'VOLTIQ | Battery Health',
  },
  telemetry: {
    eyebrow: 'IOT SENSOR STREAM',
    title: 'Live telemetry',
    subtitle: 'Real-time packet monitoring · Voltage, current, power & thermal channels',
    pageTitle: 'VOLTIQ | Live Telemetry',
  },
  ai: {
    eyebrow: 'MACHINE LEARNING',
    title: 'AI Battery Prediction',
    subtitle: 'Machine learning based battery health estimation',
    pageTitle: 'VOLTIQ | AI Prediction',
  },
};
const state = {
  activeView: 'overview',
  dashboard: null,
  current: null,
  history: [],
  liveBuffer: [],
  historyError: null,
  online: null,
  paused: false,
  pollIntervalMs: 5000,
  pollCount: 0,
  lastUpdated: null,
  healthMetric: 'all',
  teleChannel: 'all',
  timerId: null,
};

const charts = {
  overviewHealth: null,
  healthDetail: null,
  conditionDonut: null,
  telemetry: null,
};

/* ---------- Utilities ---------- */

function $(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function toValidNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function setMetricValue(id, value, unit) {
  const el = $(id);
  if (!el) return;
  const num = toValidNumber(value);
  const formatted = num !== null ? num.toFixed(1) : '--';
  el.innerHTML = `${formatted}<small>${escapeHtml(unit)}</small>`;
}

function parseIsoDate(isoString) {
  if (!isoString) return null;
  // Trim nanoseconds (>3 fractional digits) so all browsers parse Java LocalDateTime reliably
  const normalized = String(isoString).trim().replace(/(\.\d{3})\d+/, '$1');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizeReading(row) {
  if (!row || typeof row !== 'object') return null;
  const currentAmps = toValidNumber(row.currentAmps ?? row.current);
  return {
    id: row.id ?? null,
    voltage: toValidNumber(row.voltage),
    currentAmps,
    temperature: toValidNumber(row.temperature),
    soc: toValidNumber(row.soc),
    capacity: toValidNumber(row.capacity),
    soh: toValidNumber(row.soh),
    recordedAt: row.recordedAt ?? null,
  };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCondition(soh, temperature) {
  if (temperature >= 45 || soh < 70) return 'CRITICAL';
  if (temperature >= 38 || soh < 85) return 'WARNING';
  return 'HEALTHY';
}

function statusClass(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'WARNING') return 'warning';
  if (s === 'CRITICAL') return 'critical';
  if (s === 'BACKEND OFFLINE' || s === 'OFFLINE') return 'offline';
  return '';
}

function formatTime(isoString) {
  if (!isoString) return '--:--:--';
  const d = parseIsoDate(isoString);
  if (!d) return String(isoString);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function computeStats(values) {
  const nums = values.map(toValidNumber).filter((n) => n !== null);
  if (!nums.length) return { min: null, max: null, avg: null, count: 0 };
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  return { min, max, avg, count: nums.length };
}

function getActiveHistory() {
  const source = state.history.length > 0 ? state.history : state.liveBuffer;
  return source.map(normalizeReading).filter(Boolean);
}

function getOrderedHistory() {
  return getActiveHistory()
    .slice()
    .sort((a, b) => {
      const da = parseIsoDate(a.recordedAt);
      const db = parseIsoDate(b.recordedAt);
      if (da && db) return da.getTime() - db.getTime();
      if (a.id !== null && b.id !== null) return Number(a.id) - Number(b.id);
      return 0;
    });
}

function recordLiveSample(sample) {
  const normalized = normalizeReading(sample);
  if (!normalized) return;
  const key = normalized.id !== null ? `id:${normalized.id}` : `ts:${normalized.recordedAt}`;
  const exists = state.liveBuffer.some((row) => {
    const rowKey = row.id !== null && row.id !== undefined ? `id:${row.id}` : `ts:${row.recordedAt}`;
    return rowKey === key;
  });
  if (!exists) {
    state.liveBuffer.unshift(normalized);
    if (state.liveBuffer.length > 30) state.liveBuffer.length = 30;
  }
}

function chartAvailable() {
  return typeof Chart !== 'undefined';
}

function commonChartFont() {
  return { family: "'DM Sans', sans-serif", size: 10 };
}

/* ---------- Navigation / SPA Routing ---------- */

function resolveView(raw) {
  const cleaned = String(raw || '').replace(/^#\/?/, '').toLowerCase();
  return VIEW_META[cleaned] ? cleaned : 'overview';
}

function navigate(viewName, options = {}) {
  const view = resolveView(viewName);
  state.activeView = view;

  // Highlight active nav items in both desktop sidebar and mobile bar
  document.querySelectorAll('.nav[data-view]').forEach((link) => {
    const isActive = link.dataset.view === view;
    link.classList.toggle('active', isActive);
    if (isActive) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });

  // Switch visible view panel without page reload
  document.querySelectorAll('.view[data-view-panel]').forEach((panel) => {
    const isActive = panel.dataset.viewPanel === view;
    panel.classList.toggle('active', isActive);
    panel.hidden = !isActive;
  });

  // Update header metadata
  const meta = VIEW_META[view];
  setText('pageEyebrow', meta.eyebrow);
  setText('pageTitle', meta.title);
  setText('pageSubtitle', meta.subtitle);
  document.title = meta.pageTitle;

  // Keep URL hash in sync without triggering full reload or scroll jump
  if (options.updateHash !== false && window.location.hash !== `#${view}`) {
    history.replaceState(null, '', `#${view}`);
  }

  // Render the active view & ensure Chart.js canvases resize cleanly after becoming visible
  renderActiveView();
  requestAnimationFrame(() => {
    resizeVisibleCharts();
    setTimeout(resizeVisibleCharts, 80);
  });
}

function resizeVisibleCharts() {
  if (state.activeView === 'overview' && charts.overviewHealth) {
    charts.overviewHealth.resize();
  } else if (state.activeView === 'health') {
    if (charts.healthDetail) charts.healthDetail.resize();
    if (charts.conditionDonut) charts.conditionDonut.resize();
  } else if (state.activeView === 'telemetry' && charts.telemetry) {
    charts.telemetry.resize();
  }
}

/* ---------- Connectivity Status ---------- */

function updateConnectionIndicators(isOnline) {
  state.online = isOnline;
  const sidebarDot = $('sidebarDot');
  const sidebarStatus = $('sidebarStatus');
  const liveBadge = $('liveBadge');
  const liveBadgeText = $('liveBadgeText');
  const streamIndicator = $('streamIndicator');
  const streamState = $('streamState');
  const pulseDot = streamIndicator ? streamIndicator.querySelector('.pulse-dot') : null;

  if (sidebarDot) sidebarDot.classList.toggle('offline', !isOnline);
  if (sidebarStatus) sidebarStatus.textContent = isOnline ? 'SIMULATOR ONLINE' : 'BACKEND OFFLINE';

  if (liveBadge) liveBadge.classList.toggle('offline', !isOnline);
  if (liveBadgeText) liveBadgeText.textContent = isOnline ? (state.paused ? 'PAUSED' : 'LIVE DATA') : 'OFFLINE';

  if (streamIndicator) {
    streamIndicator.classList.toggle('offline', !isOnline);
    streamIndicator.classList.toggle('paused', isOnline && state.paused);
  }
  if (pulseDot) {
    pulseDot.classList.toggle('paused', !isOnline || state.paused);
  }
  if (streamState) {
    streamState.textContent = !isOnline ? 'OFFLINE' : state.paused ? 'PAUSED' : 'STREAMING';
  }
}

/* ---------- View 1: Overview ---------- */

function renderOverview() {
  const data = state.dashboard;
  if (!data) {
    if (state.online === false) {
      const statusEl = $('status');
      if (statusEl) {
        statusEl.textContent = 'BACKEND OFFLINE';
        statusEl.className = 'status offline';
      }
      setText('insight', 'Start the Spring Boot backend on port 8080, then wait for polling or click Refresh.');
    }
    return;
  }

  const soh = Number(data.soh);
  const soc = Number(data.soc);
  setText('soh', soh.toFixed(1));
  setText('ringValue', `${soh.toFixed(1)}%`);
  setMetricValue('soc', soc, '%');
  setMetricValue('temperature', data.temperature, '°C');
  setMetricValue('voltage', data.voltage, 'V');
  setMetricValue('current', data.current, 'A');

  const statusEl = $('status');
  if (statusEl) {
    statusEl.textContent = data.status;
    statusEl.className = `status ${statusClass(data.status)}`.trim();
  }

  const socBar = $('socBar');
  if (socBar) socBar.style.width = `${Math.max(0, Math.min(100, soc))}%`;

  const ring = $('ring');
  const ringColor = data.status === 'CRITICAL' ? '#ff6b72' : data.status === 'WARNING' ? '#f6b45f' : 'var(--green)';
  if (ring) {
    ring.style.background = `conic-gradient(${ringColor} ${Math.max(0, Math.min(100, soh)) * 3.6}deg, #293b35 0deg)`;
  }

  const insight =
    data.status === 'HEALTHY'
      ? 'Battery readings are currently within the demo’s normal operating bands.'
      : data.status === 'WARNING'
        ? 'One or more readings need attention. Continue monitoring the simulated telemetry.'
        : 'A critical demo threshold has been reached. Review the displayed alerts.';
  setText('insight', insight);

  const alertsList = $('alertsList');
  if (alertsList) {
    const alerts = Array.isArray(data.alerts) && data.alerts.length ? data.alerts : ['No abnormal conditions detected in simulated readings.'];
    alertsList.innerHTML = alerts
      .map((a) => {
        const lower = String(a).toLowerCase();
        const cls = lower.includes('no abnormal') ? 'ok' : lower.includes('critical') ? 'critical' : '';
        return `<div class="alert-row ${cls}">${escapeHtml(a)}</div>`;
      })
      .join('');
  }

  renderOverviewChart();
}

function renderOverviewChart() {
  if (!chartAvailable()) return;
  const ctx = $('healthChart');
  const ordered = getOrderedHistory();
  if (!ctx || !ordered.length) return;

  const labels = ordered.map((_, i) => `R${i + 1}`);
  const values = ordered.map((x) => x.soh);

  if (charts.overviewHealth) {
    charts.overviewHealth.data.labels = labels;
    charts.overviewHealth.data.datasets[0].data = values;
    charts.overviewHealth.update('none');
    return;
  }

  charts.overviewHealth = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'SOH (%)',
          data: values,
          borderColor: '#9bf06b',
          backgroundColor: 'rgba(155, 240, 107, 0.09)',
          fill: true,
          tension: 0.35,
          pointRadius: 2.5,
          pointHoverRadius: 5,
          pointBackgroundColor: '#9bf06b',
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#82909c', font: commonChartFont() }, grid: { color: '#1d2a36' } },
        y: { min: 60, max: 100, ticks: { color: '#82909c', font: commonChartFont() }, grid: { color: '#1d2a36' } },
      },
    },
  });
}

/* ---------- View 2: Battery Health ---------- */

function renderHealthView() {
  const data = state.dashboard;
  const ordered = getOrderedHistory();

  if (data) {
    const soh = Number(data.soh);
    const cap = Number(data.capacity);
    const fadePct = Math.max(0, 100 - soh);
    const lostAh = Math.max(0, NOMINAL_CAPACITY_AH - cap);

    setMetricValue('healthSoh', soh, '%');
    setMetricValue('healthCapacity', cap, 'Ah');
    setMetricValue('healthFade', fadePct, '%');

    const pill = $('healthConditionPill');
    if (pill) {
      pill.textContent = data.status;
      pill.className = `pill ${statusClass(data.status)}`.trim();
    }

    const capBar = $('healthCapBar');
    if (capBar) capBar.style.width = `${Math.max(0, Math.min(100, (cap / NOMINAL_CAPACITY_AH) * 100))}%`;
    setText('healthCapMeta', `${((cap / NOMINAL_CAPACITY_AH) * 100).toFixed(1)}% of ${NOMINAL_CAPACITY_AH.toFixed(1)} Ah nominal`);

    const fadeBar = $('healthFadeBar');
    if (fadeBar) fadeBar.style.width = `${Math.max(0, Math.min(100, fadePct * 2.5))}%`;
    setText('healthFadeMeta', `≈ ${lostAh.toFixed(1)} Ah below nominal pack`);
  }

  if (!ordered.length) {
    setMetricValue('healthTempAvg', null, '°C');
    setText('healthTempPeak', 'Peak --°C');
    setText('healthTempMeta', state.historyError ? `History API error (${state.historyError})` : 'No valid historical temperature readings');
    setText('healthSampleTag', '0 SAMPLES');
    setText('countHealthy', '0');
    setText('countWarning', '0');
    setText('countCritical', '0');
    renderHealthDetailChart([]);
    return;
  }

  const sohStats = computeStats(ordered.map((r) => r.soh));
  const capStats = computeStats(ordered.map((r) => r.capacity));
  const tempStats = computeStats(ordered.map((r) => r.temperature));
  const voltStats = computeStats(ordered.map((r) => r.voltage));
  const ampStats = computeStats(ordered.map((r) => r.currentAmps));

  if (data && sohStats.avg !== null && toValidNumber(data.soh) !== null) {
    const delta = Number(data.soh) - sohStats.avg;
    const sign = delta >= 0 ? '+' : '';
    setText('healthSohDelta', `${sign}${delta.toFixed(1)}% vs avg`);
  } else {
    setText('healthSohDelta', 'vs avg');
  }

  if (tempStats.avg !== null) {
    setMetricValue('healthTempAvg', tempStats.avg, '°C');
    setText('healthTempPeak', `Peak ${tempStats.max.toFixed(1)}°C`);
    setText('healthTempMeta', `Mean across ${tempStats.count} valid reading${tempStats.count === 1 ? '' : 's'}`);
  } else {
    setMetricValue('healthTempAvg', null, '°C');
    setText('healthTempPeak', 'Peak --°C');
    setText('healthTempMeta', 'No valid temperature values in history');
  }

  // Condition breakdown
  let healthy = 0;
  let warning = 0;
  let critical = 0;
  ordered.forEach((r) => {
    if (r.soh === null && r.temperature === null) return;
    const c = getCondition(r.soh ?? 100, r.temperature ?? 0);
    if (c === 'CRITICAL') critical += 1;
    else if (c === 'WARNING') warning += 1;
    else healthy += 1;
  });

  setText('healthSampleTag', `${ordered.length} SAMPLE${ordered.length === 1 ? '' : 'S'}`);
  setText('countHealthy', String(healthy));
  setText('countWarning', String(warning));
  setText('countCritical', String(critical));

  renderHealthDetailChart(ordered);
  renderConditionDonut(healthy, warning, critical);
  renderDiagnosticsTable(ordered[ordered.length - 1], { sohStats, capStats, tempStats, voltStats, ampStats });
  renderHealthInsights(ordered, { sohStats, tempStats, ampStats, warning, critical });
}

function renderHealthDetailChart(ordered) {
  const sourceNote =
    state.history.length > 0
      ? `Last ${ordered.length} DEMO readings`
      : state.historyError
        ? `History API unavailable (${state.historyError}) · ${ordered.length} live reading${ordered.length === 1 ? '' : 's'}`
        : `${ordered.length} live reading${ordered.length === 1 ? '' : 's'}`;

  const labelsByMode = {
    all: 'SOH (%), Capacity (Ah) & Temperature (°C)',
    soh: 'State of Health (%)',
    capacity: 'Usable Capacity (Ah)',
    temperature: 'Battery Temperature (°C)',
  };
  setText('healthChartSubtitle', `${sourceNote} · ${labelsByMode[state.healthMetric] || labelsByMode.all}`);

  const emptyEl = $('healthChartEmpty');
  const hasAnyValid = ordered.some((r) => r.soh !== null || r.capacity !== null || r.temperature !== null);
  if (emptyEl) {
    emptyEl.classList.toggle('hidden', hasAnyValid);
    if (!hasAnyValid) {
      emptyEl.textContent = state.historyError
        ? `Unable to load historical readings (${state.historyError}). Waiting for simulator data…`
        : 'Waiting for historical DEMO sensor readings…';
    }
  }

  if (!chartAvailable()) return;
  const ctx = $('healthDetailChart');
  if (!ctx || !hasAnyValid) return;

  const labels = ordered.map((r, i) => {
    const t = formatTime(r.recordedAt);
    return t && t !== '--:--:--' ? t : `R${i + 1}`;
  });

  const seriesDefs = {
    soh: {
      label: 'SOH (%)',
      unit: '%',
      data: ordered.map((r) => r.soh),
      borderColor: '#9bf06b',
      backgroundColor: 'rgba(155, 240, 107, 0.10)',
      pointBackgroundColor: '#9bf06b',
      yAxisID: 'ySoh',
      fill: state.healthMetric === 'soh',
      tension: 0.35,
      pointRadius: ordered.length <= 2 ? 4 : 2.5,
      pointHoverRadius: 5.5,
      borderWidth: 2,
      spanGaps: true,
    },
    capacity: {
      label: 'Capacity (Ah)',
      unit: 'Ah',
      data: ordered.map((r) => r.capacity),
      borderColor: '#5ed4f3',
      backgroundColor: 'rgba(94, 212, 243, 0.10)',
      pointBackgroundColor: '#5ed4f3',
      yAxisID: 'yCap',
      fill: state.healthMetric === 'capacity',
      tension: 0.35,
      pointRadius: ordered.length <= 2 ? 4 : 2.5,
      pointHoverRadius: 5.5,
      borderWidth: 2,
      spanGaps: true,
    },
    temperature: {
      label: 'Temp (°C)',
      unit: '°C',
      data: ordered.map((r) => r.temperature),
      borderColor: '#f6b45f',
      backgroundColor: 'rgba(246, 180, 95, 0.10)',
      pointBackgroundColor: '#f6b45f',
      yAxisID: 'yTemp',
      fill: state.healthMetric === 'temperature',
      tension: 0.35,
      pointRadius: ordered.length <= 2 ? 4 : 2.5,
      pointHoverRadius: 5.5,
      borderWidth: 2,
      spanGaps: true,
    },
  };

  let datasets;
  let showSohAxis = false;
  let showCapAxis = false;
  let showTempAxis = false;
  if (state.healthMetric === 'all') {
    datasets = [seriesDefs.soh, seriesDefs.capacity, seriesDefs.temperature];
    showSohAxis = true;
    showCapAxis = true;
    showTempAxis = true;
  } else {
    const key = seriesDefs[state.healthMetric] ? state.healthMetric : 'soh';
    datasets = [{ ...seriesDefs[key], yAxisID: key === 'soh' ? 'ySoh' : key === 'capacity' ? 'yCap' : 'yTemp' }];
    showSohAxis = key === 'soh';
    showCapAxis = key === 'capacity';
    showTempAxis = key === 'temperature';
  }

  const scales = {
    x: {
      ticks: { color: '#82909c', maxTicksLimit: 8, font: commonChartFont() },
      grid: { color: '#1d2a36' },
      title: { display: true, text: 'Timestamp', color: '#82909c', font: { family: "'DM Sans', sans-serif", size: 10, weight: '600' } },
    },
    ySoh: {
      display: showSohAxis,
      position: 'left',
      min: 60,
      max: 100,
      ticks: { color: '#9bf06b', font: commonChartFont(), callback: (v) => `${v}%` },
      grid: { color: '#1d2a36' },
      title: { display: true, text: 'SOH (%)', color: '#9bf06b', font: { family: "'DM Sans', sans-serif", size: 10, weight: '600' } },
    },
    yCap: {
      display: showCapAxis,
      position: showSohAxis ? 'right' : 'left',
      min: 40,
      max: 65,
      ticks: { color: '#5ed4f3', font: commonChartFont(), callback: (v) => `${v} Ah` },
      grid: { color: '#1d2a36', drawOnChartArea: !showSohAxis },
      title: { display: true, text: 'Capacity (Ah)', color: '#5ed4f3', font: { family: "'DM Sans', sans-serif", size: 10, weight: '600' } },
    },
    yTemp: {
      display: showTempAxis,
      position: showSohAxis || showCapAxis ? 'right' : 'left',
      min: 20,
      max: 50,
      ticks: { color: '#f6b45f', font: commonChartFont(), callback: (v) => `${v}°C` },
      grid: { color: '#1d2a36', drawOnChartArea: !showSohAxis && !showCapAxis },
      title: { display: true, text: 'Temp (°C)', color: '#f6b45f', font: { family: "'DM Sans', sans-serif", size: 10, weight: '600' } },
    },
  };

  if (charts.healthDetail) {
    charts.healthDetail.data.labels = labels;
    charts.healthDetail.data.datasets = datasets;
    charts.healthDetail.options.scales = scales;
    charts.healthDetail.update('none');
    return;
  }

  charts.healthDetail = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: { color: '#c4cfd6', boxWidth: 10, usePointStyle: true, padding: 12, font: commonChartFont() },
        },
        tooltip: {
          enabled: true,
          backgroundColor: '#0c141d',
          borderColor: '#2a3c4c',
          borderWidth: 1,
          titleColor: '#edf3f4',
          bodyColor: '#cdd6db',
          padding: 10,
          callbacks: {
            label(item) {
              const val = toValidNumber(item.raw);
              const unit = item.dataset.unit || '';
              return val !== null ? ` ${item.dataset.label.replace(/\s*\([^)]*\)/, '')}: ${val.toFixed(1)} ${unit}` : ` ${item.dataset.label}: --`;
            },
          },
        },
      },
      scales,
    },
  });
}

function renderConditionDonut(healthy, warning, critical) {
  if (!chartAvailable()) return;
  const ctx = $('conditionChart');
  if (!ctx) return;

  const dataValues = [healthy, warning, critical];
  if (charts.conditionDonut) {
    charts.conditionDonut.data.datasets[0].data = dataValues;
    charts.conditionDonut.update('none');
    return;
  }

  charts.conditionDonut = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Healthy', 'Warning', 'Critical'],
      datasets: [
        {
          data: dataValues,
          backgroundColor: ['#9bf06b', '#f6b45f', '#ff6b72'],
          borderColor: '#101923',
          borderWidth: 3,
          hoverOffset: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      animation: { duration: 250 },
      plugins: {
        legend: { display: false },
      },
    },
  });
}

function fmtVal(val, unit, stats) {
  return val !== null ? `${val.toFixed(1)} ${unit}` : '--';
}

function fmtRange(stats, unit) {
  return stats.min !== null && stats.max !== null ? `${stats.min.toFixed(1)} – ${stats.max.toFixed(1)} ${unit}` : '--';
}

function fmtAvg(stats, unit) {
  return stats.avg !== null ? `${stats.avg.toFixed(1)} ${unit}` : '--';
}

function renderDiagnosticsTable(latest, stats) {
  const tbody = $('diagnosticsBody');
  if (!tbody || !latest) return;

  const rows = [
    {
      name: 'State of Health',
      current: fmtVal(latest.soh, '%'),
      range: fmtRange(stats.sohStats, '%'),
      avg: fmtAvg(stats.sohStats, '%'),
      band: '≥ 85 %',
      state: latest.soh === null ? 'HEALTHY' : latest.soh < 70 ? 'CRITICAL' : latest.soh < 85 ? 'WARNING' : 'HEALTHY',
    },
    {
      name: 'Usable Capacity',
      current: fmtVal(latest.capacity, 'Ah'),
      range: fmtRange(stats.capStats, 'Ah'),
      avg: fmtAvg(stats.capStats, 'Ah'),
      band: '51 – 60 Ah',
      state: latest.capacity === null ? 'HEALTHY' : latest.capacity < 42 ? 'CRITICAL' : latest.capacity < 51 ? 'WARNING' : 'HEALTHY',
    },
    {
      name: 'Pack Temperature',
      current: fmtVal(latest.temperature, '°C'),
      range: fmtRange(stats.tempStats, '°C'),
      avg: fmtAvg(stats.tempStats, '°C'),
      band: '< 38 °C',
      state: latest.temperature === null ? 'HEALTHY' : latest.temperature >= 45 ? 'CRITICAL' : latest.temperature >= 38 ? 'WARNING' : 'HEALTHY',
    },
    {
      name: 'Pack Voltage',
      current: fmtVal(latest.voltage, 'V'),
      range: fmtRange(stats.voltStats, 'V'),
      avg: fmtAvg(stats.voltStats, 'V'),
      band: '330 – 405 V',
      state: 'HEALTHY',
    },
    {
      name: 'Current Draw',
      current: fmtVal(latest.currentAmps, 'A'),
      range: fmtRange(stats.ampStats, 'A'),
      avg: fmtAvg(stats.ampStats, 'A'),
      band: '4 – 32 A',
      state: 'HEALTHY',
    },
  ];

  tbody.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td class="mono">${escapeHtml(r.current)}</td>
        <td class="mono muted-inline">${escapeHtml(r.range)}</td>
        <td class="mono">${escapeHtml(r.avg)}</td>
        <td class="muted-inline">${escapeHtml(r.band)}</td>
        <td><span class="pill ${statusClass(r.state)}">${escapeHtml(r.state)}</span></td>
      </tr>`
    )
    .join('');
}

function renderHealthInsights(ordered, { sohStats, tempStats, ampStats, warning, critical }) {
  const container = $('healthInsightsList');
  if (!container) return;

  const validSohRows = ordered.filter((r) => r.soh !== null);
  const firstSoh = validSohRows.length ? validSohRows[0].soh : null;
  const lastSoh = validSohRows.length ? validSohRows[validSohRows.length - 1].soh : null;
  const trendText =
    firstSoh === null || lastSoh === null || sohStats.avg === null
      ? 'Insufficient valid SOH readings to compute trend.'
      : Math.abs(lastSoh - firstSoh) < 1
        ? `SOH remained stable across the last ${validSohRows.length} readings (avg ${sohStats.avg.toFixed(1)}%).`
        : lastSoh - firstSoh > 0
          ? `Estimated SOH shifted +${(lastSoh - firstSoh).toFixed(1)}% over the window (avg ${sohStats.avg.toFixed(1)}%).`
          : `Estimated SOH shifted ${(lastSoh - firstSoh).toFixed(1)}% over the window (avg ${sohStats.avg.toFixed(1)}%).`;

  const validTempRows = ordered.filter((r) => r.temperature !== null);
  const elevatedThermal = validTempRows.filter((r) => r.temperature >= 38).length;
  const thermalCls = validTempRows.length && elevatedThermal > validTempRows.length * 0.4 ? 'warn' : '';
  const thermalBody =
    tempStats.max === null
      ? 'No valid temperature readings available.'
      : elevatedThermal > 0
        ? `${elevatedThermal} of ${validTempRows.length} recent readings reached ≥ 38°C (avg ${tempStats.avg.toFixed(1)}°C, peak ${tempStats.max.toFixed(1)}°C).`
        : `All ${validTempRows.length} recent readings stayed below 38°C (avg ${tempStats.avg.toFixed(1)}°C, peak ${tempStats.max.toFixed(1)}°C).`;

  const peakAmpText = ampStats.max !== null ? `${ampStats.max.toFixed(1)} A` : '--';
  const items = [
    {
      cls: '',
      title: 'SOH Trend Summary',
      body: trendText,
    },
    {
      cls: thermalCls,
      title: 'Thermal Exposure',
      body: thermalBody,
    },
    {
      cls: critical > 0 ? 'crit' : warning > 0 ? 'warn' : '',
      title: 'Load & Operating Envelope',
      body: `Peak current draw observed: ${peakAmpText}. Warning samples: ${warning}. Critical samples: ${critical}.`,
    },
  ];

  container.innerHTML = items
    .map(
      (i) => `
      <div class="insight-item ${i.cls}">
        <strong>${escapeHtml(i.title)}</strong>
        ${escapeHtml(i.body)}
      </div>`
    )
    .join('');
}

/* ---------- View 3: Live Telemetry ---------- */

function renderTelemetryView() {
  const cur = state.current;
  const ordered = getOrderedHistory();

  setText('telePollCount', String(state.pollCount));
  if (state.lastUpdated) {
    setText('teleLastTime', formatTime(state.lastUpdated));
  }

  if (cur) {
    const raw = cur ? normalizeReading(cur) : null;
    if (raw && raw.voltage !== null && raw.currentAmps !== null) {
      const kw = (raw.voltage * raw.currentAmps) / 1000;
      setMetricValue('telePower', kw, 'kW');
      setText('telePowerMeta', `${raw.voltage.toFixed(1)} V × ${raw.currentAmps.toFixed(1)} A`);
    } else {
      setMetricValue('telePower', null, 'kW');
      setText('telePowerMeta', 'Voltage × Current');
    }

    setText('telePacketId', `#${cur.id ?? '--'}`);
    setMetricValue('teleVoltage', raw ? raw.voltage : null, 'V');
    setMetricValue('teleCurrent', raw ? raw.currentAmps : null, 'A');
    setMetricValue('teleTemp', raw ? raw.temperature : null, '°C');

    const rawBox = $('rawJsonBox');
    if (rawBox) {
      rawBox.textContent = JSON.stringify(cur, null, 2);
    }
  }

  if (ordered.length) {
    const vStats = computeStats(ordered.map((r) => r.voltage));
    const aStats = computeStats(ordered.map((r) => r.currentAmps));
    const tStats = computeStats(ordered.map((r) => r.temperature));

    setText('teleVoltageRange', `Range: ${fmtRange(vStats, 'V')}`);
    setText('teleCurrentRange', `Range: ${fmtRange(aStats, 'A')}`);
    setText('teleTempRange', `Range: ${fmtRange(tStats, '°C')}`);

    renderTelemetryChart(ordered);
    renderTelemetryTable(getActiveHistory());
  }
}

function renderTelemetryChart(ordered) {
  if (!chartAvailable()) return;
  const ctx = $('telemetryChart');
  if (!ctx || !ordered.length) return;

  const labels = ordered.map((r) => formatTime(r.recordedAt));
  const channels = {
    voltage: {
      label: 'Voltage (V)',
      data: ordered.map((r) => r.voltage),
      borderColor: '#9bf06b',
      backgroundColor: 'rgba(155, 240, 107, 0.08)',
      yAxisID: 'yLeft',
      fill: false,
      tension: 0.3,
      pointRadius: 2,
      borderWidth: 2,
      spanGaps: true,
    },
    current: {
      label: 'Current (A)',
      data: ordered.map((r) => r.currentAmps),
      borderColor: '#5ed4f3',
      backgroundColor: 'rgba(94, 212, 243, 0.08)',
      yAxisID: 'yRight',
      fill: false,
      tension: 0.3,
      pointRadius: 2,
      borderWidth: 2,
      spanGaps: true,
    },
    temperature: {
      label: 'Temp (°C)',
      data: ordered.map((r) => r.temperature),
      borderColor: '#f6b45f',
      backgroundColor: 'rgba(246, 180, 95, 0.08)',
      yAxisID: 'yRight',
      fill: false,
      tension: 0.3,
      pointRadius: 2,
      borderWidth: 2,
      spanGaps: true,
    },
    soc: {
      label: 'SOC (%)',
      data: ordered.map((r) => r.soc),
      borderColor: '#a992ff',
      backgroundColor: 'rgba(169, 146, 255, 0.08)',
      yAxisID: 'yRight',
      fill: false,
      tension: 0.3,
      pointRadius: 2,
      borderWidth: 2,
      spanGaps: true,
    },
  };

  let datasets;
  let showRightAxis = false;
  const prefix = state.history.length === 0 && state.historyError ? `History API ${state.historyError} (live buffer) · ` : '';
  if (state.teleChannel === 'all') {
    datasets = [channels.voltage, channels.current, channels.temperature, channels.soc];
    showRightAxis = true;
    setText('teleChartSubtitle', `${prefix}Multi-channel feed · Voltage on left axis, Current/Temp/SOC on right axis`);
  } else {
    const picked = { ...channels[state.teleChannel], yAxisID: 'yLeft', fill: true };
    datasets = [picked];
    setText('teleChartSubtitle', `${prefix}Single-channel focus · ${picked.label}`);
  }

  if (charts.telemetry) {
    charts.telemetry.data.labels = labels;
    charts.telemetry.data.datasets = datasets;
    charts.telemetry.options.scales.yRight.display = showRightAxis;
    charts.telemetry.update('none');
    return;
  }

  charts.telemetry = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 150 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          labels: { color: '#aebbc4', boxWidth: 10, usePointStyle: true, font: commonChartFont() },
        },
      },
      scales: {
        x: {
          ticks: { color: '#82909c', maxTicksLimit: 9, font: commonChartFont() },
          grid: { color: '#1d2a36' },
        },
        yLeft: {
          position: 'left',
          ticks: { color: '#82909c', font: commonChartFont() },
          grid: { color: '#1d2a36' },
        },
        yRight: {
          position: 'right',
          display: showRightAxis,
          ticks: { color: '#82909c', font: commonChartFont() },
          grid: { drawOnChartArea: false },
        },
      },
    },
  });
}

function renderTelemetryTable(rows) {
  const tbody = $('telemetryTableBody');
  if (!tbody) return;
  setText('teleRowCount', `${rows.length} ROW${rows.length === 1 ? '' : 'S'}`);

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-cell">No packets available yet.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .slice(0, 20)
    .map((r, idx) => {
      const v = toValidNumber(r.voltage);
      const a = toValidNumber(r.currentAmps);
      const t = toValidNumber(r.temperature);
      const soc = toValidNumber(r.soc);
      const soh = toValidNumber(r.soh);
      const kw = v !== null && a !== null ? (v * a) / 1000 : null;
      const cond = getCondition(soh ?? 100, t ?? 0);
      return `
        <tr class="${idx === 0 ? 'newest-row' : ''}">
          <td class="mono">#${escapeHtml(r.id ?? '--')}</td>
          <td class="mono muted-inline">${escapeHtml(formatTime(r.recordedAt))}</td>
          <td class="mono">${v !== null ? `${v.toFixed(1)} V` : '--'}</td>
          <td class="mono">${a !== null ? `${a.toFixed(1)} A` : '--'}</td>
          <td class="mono">${kw !== null ? `${kw.toFixed(2)} kW` : '--'}</td>
          <td class="mono">${t !== null ? `${t.toFixed(1)} °C` : '--'}</td>
          <td class="mono">${soc !== null ? `${soc.toFixed(1)}%` : '--'}</td>
          <td class="mono">${soh !== null ? `${soh.toFixed(1)}%` : '--'}</td>
          <td><span class="pill ${statusClass(cond)}">${cond}</span></td>
        </tr>`;
    })
    .join('');
}

function renderActiveView() {
  if (state.activeView === 'overview') renderOverview();
  else if (state.activeView === 'health') renderHealthView();
  else if (state.activeView === 'telemetry') renderTelemetryView();
  else if (state.activeView === 'ai') {
    // AI prediction page is ready for user input.
  }
}

/* ---------- Data Fetching ---------- */
async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchAllData() {
  const [dashRes, curRes, histRes] = await Promise.allSettled([
    fetchJson(`${API}/dashboard`),
    fetchJson(`${API}/current`),
    fetchJson(`${API}/history`),
  ]);

  let anyOk = false;
  if (dashRes.status === 'fulfilled') {
    state.dashboard = dashRes.value;
    anyOk = true;
  }
  if (curRes.status === 'fulfilled') {
    state.current = curRes.value;
    recordLiveSample(curRes.value);
    anyOk = true;
  }
  if (histRes.status === 'fulfilled' && Array.isArray(histRes.value)) {
    state.history = histRes.value;
    state.historyError = null;
    anyOk = true;
  } else if (histRes.status === 'rejected') {
    state.historyError = histRes.reason ? histRes.reason.message : 'unavailable';
  }

  if (anyOk) {
    state.pollCount += 1;
    state.lastUpdated = (state.current && state.current.recordedAt) || (state.dashboard && state.dashboard.recordedAt) || new Date().toISOString();
    updateConnectionIndicators(true);
  } else {
    updateConnectionIndicators(false);
  }

  renderActiveView();
}

function startPolling() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = setInterval(() => {
    if (!state.paused) fetchAllData();
  }, state.pollIntervalMs);
}

/* ---------- Event Listeners ---------- */

function bindEvents() {
  // Navigation links (sidebar + mobile nav)
  document.querySelectorAll('.nav[data-view]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(link.dataset.view);
    });
  });

  // Browser back/forward hash changes
  window.addEventListener('hashchange', () => {
    navigate(window.location.hash, { updateHash: false });
  });

  // Battery health chart metric toggle
  document.querySelectorAll('[data-health-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-health-metric]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.healthMetric = btn.dataset.healthMetric;
      renderHealthDetailChart(getOrderedHistory());
    });
  });

  // Telemetry chart channel toggle
  document.querySelectorAll('[data-tele-channel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-tele-channel]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.teleChannel = btn.dataset.teleChannel;
      renderTelemetryChart(getOrderedHistory());
    });
  });

  // Telemetry pause / resume button
  const pauseBtn = $('togglePauseBtn');
  if (pauseBtn) {
    pauseBtn.addEventListener('click', () => {
      state.paused = !state.paused;
      pauseBtn.textContent = state.paused ? 'Resume' : 'Pause';
      updateConnectionIndicators(state.online !== false);
    });
  }

  // Telemetry manual refresh button
  const refreshBtn = $('refreshNowBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      fetchAllData();
    });
  }

  // Polling cadence dropdown
  const pollRate = $('pollRate');
  if (pollRate) {
    pollRate.addEventListener('change', () => {
      state.pollIntervalMs = Number(pollRate.value) || 5000;
      startPolling();
    });
  }

  // Copy raw JSON button
  const copyBtn = $('copyJsonBtn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const box = $('rawJsonBox');
      if (!box) return;
      try {
        await navigator.clipboard.writeText(box.textContent);
        const orig = copyBtn.textContent;
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = orig;
        }, 1400);
      } catch {
        copyBtn.textContent = 'Copy failed';
        setTimeout(() => {
          copyBtn.textContent = 'Copy JSON';
        }, 1400);
      }
    });
  }
  // AI Battery Health Prediction
  const predictionForm = $('predictionForm');

  if (predictionForm) {
    predictionForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const button = predictionForm.querySelector('button[type="submit"]');
      const result = $('predictedSOH');
      const message = $('predictionMessage');
      const warning = $('predictionWarning');

      button.disabled = true;
      button.textContent = 'Predicting...';
      result.textContent = '-- %';
      message.textContent = 'Sending data to AI model...';
      warning.textContent = '';

      try {
        const formData = new FormData(predictionForm);
        const payload = Object.fromEntries(formData.entries());

        Object.keys(payload).forEach(key => {
          payload[key] = Number(payload[key]);
        });

        const response = await fetch('http://localhost:8080/api/ai/predict', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || data.error || 'Prediction request failed');
        }

        result.textContent = Number(data.predicted_soh).toFixed(2) + ' %';
        message.textContent = 'AI prediction completed successfully.';
        warning.textContent = data.warning || 'Educational synthetic-data demonstration only.';

      } catch (error) {
        result.textContent = '-- %';
        message.textContent = 'Prediction failed: ' + error.message;
        warning.textContent = 'Check that the Python ML service and Spring Boot backend are running.';
      } finally {
        button.disabled = false;
        button.textContent = '✦ Predict Battery Health';
      }
    });
  }
}

/* ---------- Boot ---------- */

bindEvents();
navigate(window.location.hash || 'overview', { updateHash: false });
fetchAllData();
startPolling();
