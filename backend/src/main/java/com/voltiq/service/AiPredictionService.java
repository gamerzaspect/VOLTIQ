package com.voltiq.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.voltiq.model.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.client.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import static org.springframework.http.HttpStatus.*;

@Service
public class AiPredictionService {
    public record Estimate(String created, AiPredictionRequest inputs, double soh) {}
    private final RestClient client;
    private final JdbcTemplate db;
    private final ObjectMapper mapper;

    public AiPredictionService(@Value("${voltiq.model-url}") String url,
                               JdbcTemplate db, ObjectMapper mapper) {
        var http = new SimpleClientHttpRequestFactory();
        http.setConnectTimeout(3000);
        http.setReadTimeout(10000);
        client = RestClient.builder().baseUrl(url).requestFactory(http).build();
        this.db = db;
        this.mapper = mapper;
        db.execute("CREATE TABLE IF NOT EXISTS predictions (id BIGINT AUTO_INCREMENT PRIMARY KEY, entry TEXT NOT NULL)");
    }

    public List<Estimate> history() {
        return db.query("SELECT entry FROM predictions ORDER BY id DESC LIMIT 100", (rs, index) -> {
            try {
                return mapper.readValue(rs.getString(1), Estimate.class);
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("Invalid prediction record", e);
            }
        });
    }

    public AiPredictionResponse predict(AiPredictionRequest inputs) {
        try {
            var result = client.post().uri("/predict").body(inputs).retrieve().body(AiPredictionResponse.class);
            if (result == null || result.predicted_soh() == null || !Double.isFinite(result.predicted_soh())
                    || result.predicted_soh() < 0 || result.predicted_soh() > 100
                    || !"SYNTHETIC_DEMO".equals(result.data_type())) {
                throw new ResponseStatusException(BAD_GATEWAY, "Invalid model response");
            }
            var entry = new Estimate(Instant.now().toString(), inputs, result.predicted_soh());
            db.update("INSERT INTO predictions(entry) VALUES (?)", mapper.writeValueAsString(entry));
            return result;
        } catch (HttpClientErrorException e) {
            throw new ResponseStatusException(BAD_REQUEST, "Check the ten battery inputs and ranges.");
        } catch (RestClientException e) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "Start the Python prediction service and retry.");
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Could not record estimate", e);
        }
    }
}
