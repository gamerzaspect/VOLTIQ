
package com.voltiq.controller;

import com.voltiq.model.AiPredictionRequest;
import com.voltiq.model.AiPredictionResponse;
import com.voltiq.service.AiPredictionService;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/ai")
public class AiPredictionController {

    private final AiPredictionService aiPredictionService;

    public AiPredictionController(AiPredictionService aiPredictionService) {
        this.aiPredictionService = aiPredictionService;
    }

    @GetMapping("/history")
    public java.util.List<AiPredictionService.Estimate> history() {
        return aiPredictionService.history();
    }

    @PostMapping("/predict")
    public ResponseEntity<AiPredictionResponse> predict(
            @jakarta.validation.Valid @RequestBody AiPredictionRequest request) {

        AiPredictionResponse response =
                aiPredictionService.predict(request);

        return ResponseEntity.ok(response);
    }
}
