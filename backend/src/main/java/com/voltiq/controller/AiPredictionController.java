
package com.voltiq.controller;

import com.voltiq.model.AiPredictionRequest;
import com.voltiq.model.AiPredictionResponse;
import com.voltiq.service.AiPredictionService;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/ai")
@CrossOrigin(origins = "*")
public class AiPredictionController {

    private final AiPredictionService aiPredictionService;

    public AiPredictionController(AiPredictionService aiPredictionService) {
        this.aiPredictionService = aiPredictionService;
    }

    @PostMapping("/predict")
    public ResponseEntity<AiPredictionResponse> predict(
            @RequestBody AiPredictionRequest request) {

        AiPredictionResponse response =
                aiPredictionService.predict(request);

        return ResponseEntity.ok(response);
    }
}
