
package com.voltiq.model;

public record AiPredictionResponse(
    double predicted_soh,
    String data_type,
    String warning
) {}
