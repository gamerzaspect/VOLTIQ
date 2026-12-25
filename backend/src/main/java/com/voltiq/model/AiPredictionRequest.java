
package com.voltiq.model;

public record AiPredictionRequest(
    int cycle_index,
    double voltage,
    double current_amps,
    double temperature,
    double soc,
    double thermal_stress,
    double c_rate,
    double rolling_voltage_mean,
    double rolling_temperature_mean,
    double rolling_current_mean
) {}
