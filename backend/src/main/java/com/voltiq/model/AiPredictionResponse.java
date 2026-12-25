
package com.voltiq.model;

public record AiPredictionResponse(
    Double predicted_soh,
    String data_type,
    String warning
) {}
