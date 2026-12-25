package com.voltiq.repository;

import com.voltiq.model.BatteryData;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface BatteryRepository extends JpaRepository<BatteryData, Long> {
    List<BatteryData> findTop30ByOrderByRecordedAtDesc();
}
