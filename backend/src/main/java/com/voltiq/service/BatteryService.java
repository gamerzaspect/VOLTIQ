package com.voltiq.service;

import com.voltiq.model.BatteryData;
import com.voltiq.repository.BatteryRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;

@Service
public class BatteryService {
    private static final Logger log = LoggerFactory.getLogger(BatteryService.class);
    private static final int INITIAL_DEMO_READINGS = 12;
    private static final int MAX_STORED_READINGS = 200;

    private final BatteryRepository repo;
    private final HealthPredictionService predictor;
    private final Deque<BatteryData> fallbackHistory = new ArrayDeque<>();
    private volatile BatteryData latest;

    // Smoothed simulator state so consecutive demo readings form realistic curves
    private double simSoc = 78.0;
    private double simTemp = 31.5;
    private double simCapacity = 56.4;
    private double simAmps = 14.5;

    public BatteryService(BatteryRepository repo, HealthPredictionService predictor) {
        this.repo = repo;
        this.predictor = predictor;
        seedInitialDemoReadings();
    }

    private synchronized void seedInitialDemoReadings() {
        try {
            long existing = repo.count();
            if (existing > 0) {
                List<BatteryData> recent = repo.findTop30ByOrderByRecordedAtDesc();
                if (!recent.isEmpty()) {
                    latest = recent.get(0);
                    fallbackHistory.clear();
                    for (int i = recent.size() - 1; i >= 0; i--) {
                        fallbackHistory.addFirst(recent.get(i));
                    }
                    simSoc = latest.getSoc();
                    simTemp = latest.getTemperature();
                    simCapacity = latest.getCapacity();
                    simAmps = latest.getCurrentAmps();
                    return;
                }
            }
        } catch (Exception ex) {
            log.warn("Unable to inspect existing battery readings during startup: {}", ex.getMessage());
        }

        // Seed clearly correlated demo telemetry spaced 5s apart so charts have history immediately on startup
        LocalDateTime now = LocalDateTime.now();
        for (int i = INITIAL_DEMO_READINGS - 1; i >= 0; i--) {
            generateReading(now.minusSeconds(i * 5L));
        }
        log.info("Seeded {} initial simulated DEMO battery readings.", INITIAL_DEMO_READINGS);
    }

    public synchronized BatteryData generateReading() {
        return generateReading(LocalDateTime.now());
    }

    private synchronized BatteryData generateReading(LocalDateTime timestamp) {
        ThreadLocalRandom rnd = ThreadLocalRandom.current();

        simSoc = clamp(simSoc + rnd.nextDouble(-2.8, 2.4), 35.0, 96.0);
        simTemp = clamp(simTemp + rnd.nextDouble(-1.2, 1.4), 25.0, 43.0);
        simCapacity = clamp(simCapacity + rnd.nextDouble(-0.45, 0.35), 48.0, 59.0);
        simAmps = clamp(simAmps + rnd.nextDouble(-3.2, 3.2), 4.0, 32.0);
        double voltage = clamp(334.0 + (simSoc / 100.0) * 66.0 + rnd.nextDouble(-2.5, 2.5), 330.0, 405.0);
        double soh = predictor.estimateSoh(simCapacity);

        BatteryData reading = new BatteryData(voltage, simAmps, simTemp, simSoc, simCapacity, soh, timestamp);
        try {
            reading = repo.save(reading);
            pruneOldReadingsIfNeeded();
        } catch (Exception ex) {
            log.error("Failed to persist simulated battery reading to H2 database; keeping in memory buffer: {}", ex.getMessage());
        }

        latest = reading;
        fallbackHistory.addFirst(reading);
        while (fallbackHistory.size() > 30) {
            fallbackHistory.removeLast();
        }
        return latest;
    }

    private void pruneOldReadingsIfNeeded() {
        long count = repo.count();
        if (count > MAX_STORED_READINGS) {
            List<BatteryData> all = repo.findAll(org.springframework.data.domain.Sort.by(org.springframework.data.domain.Sort.Direction.ASC, "recordedAt"));
            int toDelete = (int) (count - MAX_STORED_READINGS);
            if (toDelete > 0 && toDelete < all.size()) {
                repo.deleteAllInBatch(all.subList(0, toDelete));
            }
        }
    }

    public Map<String, Object> dashboard() {
        BatteryData b = latest != null ? latest : generateReading();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", b.getId());
        m.put("voltage", round(b.getVoltage()));
        m.put("current", round(b.getCurrentAmps()));
        m.put("currentAmps", round(b.getCurrentAmps()));
        m.put("temperature", round(b.getTemperature()));
        m.put("soc", round(b.getSoc()));
        m.put("capacity", round(b.getCapacity()));
        m.put("soh", round(b.getSoh()));
        m.put("status", predictor.condition(b.getSoh(), b.getTemperature()));
        m.put("alerts", alerts(b));
        m.put("recordedAt", b.getRecordedAt());
        return m;
    }

    private List<String> alerts(BatteryData b) {
        List<String> a = new ArrayList<>();
        if (b.getTemperature() >= 38) a.add("Battery temperature is elevated.");
        if (b.getSoh() < 85) a.add("Estimated battery health is below 85%.");
        if (a.isEmpty()) a.add("No abnormal conditions detected in simulated readings.");
        return a;
    }

    public BatteryData current() {
        return latest != null ? latest : generateReading();
    }

    public List<BatteryData> history() {
        try {
            List<BatteryData> rows = repo.findTop30ByOrderByRecordedAtDesc();
            if (rows != null && !rows.isEmpty()) {
                return rows;
            }
        } catch (Exception ex) {
            log.error("Database query failed for /api/battery/history, serving in-memory fallback buffer: {}", ex.getMessage());
        }
        synchronized (this) {
            return new ArrayList<>(fallbackHistory);
        }
    }

    private double round(double v) {
        return Math.round(v * 10.0) / 10.0;
    }

    private double clamp(double v, double min, double max) {
        return Math.max(min, Math.min(max, v));
    }
}
