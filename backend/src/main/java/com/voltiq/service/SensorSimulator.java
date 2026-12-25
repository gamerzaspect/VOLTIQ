package com.voltiq.service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
@Component
public class SensorSimulator {
 private final BatteryService service;
 public SensorSimulator(BatteryService service){this.service=service;}
 @Scheduled(fixedRate=5000) public void update(){service.generateReading();}
}
