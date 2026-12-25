package com.voltiq.model;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
public class BatteryData {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private double voltage;
    private double currentAmps;
    private double temperature;
    private double soc;
    private double capacity;
    private double soh;
    private LocalDateTime recordedAt;

    public BatteryData() {}

    public BatteryData(double voltage, double currentAmps, double temperature, double soc, double capacity, double soh) {
        this(voltage, currentAmps, temperature, soc, capacity, soh, LocalDateTime.now());
    }

    public BatteryData(double voltage, double currentAmps, double temperature, double soc, double capacity, double soh, LocalDateTime recordedAt) {
        this.voltage = voltage;
        this.currentAmps = currentAmps;
        this.temperature = temperature;
        this.soc = soc;
        this.capacity = capacity;
        this.soh = soh;
        this.recordedAt = recordedAt != null ? recordedAt : LocalDateTime.now();
    }

    public Long getId() { return id; }
    public double getVoltage() { return voltage; }
    public double getCurrentAmps() { return currentAmps; }
    public double getTemperature() { return temperature; }
    public double getSoc() { return soc; }
    public double getCapacity() { return capacity; }
    public double getSoh() { return soh; }
    public LocalDateTime getRecordedAt() { return recordedAt; }
}
