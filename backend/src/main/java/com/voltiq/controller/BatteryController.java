package com.voltiq.controller;
import com.voltiq.model.BatteryData;
import com.voltiq.service.BatteryService;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController
@RequestMapping("/api/battery")
@CrossOrigin(origins="*")
public class BatteryController {
 private final BatteryService service;
 public BatteryController(BatteryService service){this.service=service;}
 @GetMapping("/dashboard") public Map<String,Object> dashboard(){return service.dashboard();}
 @GetMapping("/current") public BatteryData current(){return service.current();}
 @GetMapping("/history") public List<BatteryData> history(){return service.history();}
}
