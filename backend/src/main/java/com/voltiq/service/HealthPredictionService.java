package com.voltiq.service;
import org.springframework.stereotype.Service;
@Service
public class HealthPredictionService {
 // Demonstration estimate only: SOH is based on nominal capacity of 60 Ah.
 public double estimateSoh(double capacity) {
  return Math.max(0, Math.min(100, capacity / 60.0 * 100.0));
 }
 public String condition(double soh, double temperature) {
  if (temperature >= 45 || soh < 70) return "CRITICAL";
  if (temperature >= 38 || soh < 85) return "WARNING";
  return "HEALTHY";
 }
}
