
package com.voltiq.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.voltiq.model.AiPredictionRequest;
import com.voltiq.model.AiPredictionResponse;
import org.springframework.stereotype.Service;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.io.OutputStream;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class AiPredictionService {

    private final ObjectMapper objectMapper;

    public AiPredictionService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public AiPredictionResponse predict(AiPredictionRequest request) {

        HttpURLConnection connection = null;

        try {
            Map<String, Object> payload = new LinkedHashMap<>();

            payload.put("cycle_index", request.cycle_index());
            payload.put("voltage", request.voltage());
            payload.put("current_amps", request.current_amps());
            payload.put("temperature", request.temperature());
            payload.put("soc", request.soc());
            payload.put("thermal_stress", request.thermal_stress());
            payload.put("c_rate", request.c_rate());
            payload.put("rolling_voltage_mean", request.rolling_voltage_mean());
            payload.put("rolling_temperature_mean", request.rolling_temperature_mean());
            payload.put("rolling_current_mean", request.rolling_current_mean());

            String json = objectMapper.writeValueAsString(payload);
            byte[] requestBody = json.getBytes(StandardCharsets.UTF_8);

            URL url = new URL("http://127.0.0.1:8000/predict");

            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Accept", "application/json");
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(requestBody.length);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(10000);

            try (OutputStream output = connection.getOutputStream()) {
                output.write(requestBody);
                output.flush();
            }

            int status = connection.getResponseCode();

            InputStream responseStream = status >= 200 && status < 300
                    ? connection.getInputStream()
                    : connection.getErrorStream();

            String responseBody;

            try (InputStream input = responseStream) {
                responseBody = new String(
                        input.readAllBytes(),
                        StandardCharsets.UTF_8
                );
            }

            if (status < 200 || status >= 300) {
                throw new IllegalStateException(
                        "AI service returned HTTP " + status + ": " + responseBody
                );
            }

            return objectMapper.readValue(
                    responseBody,
                    AiPredictionResponse.class
            );

        } catch (Exception error) {
            throw new IllegalStateException(
                    "AI prediction failed: " + error.getMessage(), error
            );
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }
}
