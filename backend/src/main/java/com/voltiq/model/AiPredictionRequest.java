
package com.voltiq.model;
import jakarta.validation.constraints.NotNull;

public record AiPredictionRequest(
    @NotNull @jakarta.validation.constraints.Min(1) @jakarta.validation.constraints.Max(200) Integer cycle_index,
    @NotNull Double voltage,
    @NotNull Double current_amps,
    @NotNull Double temperature,
    @NotNull Double soc,
    @NotNull Double thermal_stress,
    @NotNull Double c_rate,
    @NotNull Double rolling_voltage_mean,
    @NotNull Double rolling_temperature_mean,
    @NotNull Double rolling_current_mean
) {}
