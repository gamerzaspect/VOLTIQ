-- Optional reference schema. Spring Boot/H2 creates the table automatically.
CREATE TABLE battery_data (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 voltage DOUBLE NOT NULL,
 current_amps DOUBLE NOT NULL,
 temperature DOUBLE NOT NULL,
 soc DOUBLE NOT NULL,
 capacity DOUBLE NOT NULL,
 soh DOUBLE NOT NULL,
 recorded_at TIMESTAMP
);
