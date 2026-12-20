CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'operator',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS water_quality_telemetry (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    node_id VARCHAR(50) NOT NULL,
    mq135_value DOUBLE PRECISION,
    ammonia_calculated DOUBLE PRECISION,
    ph_value DOUBLE PRECISION,
    temperature_value DOUBLE PRECISION,
    turbidity_value DOUBLE PRECISION,
    water_level DOUBLE PRECISION,
    valve_status BOOLEAN,
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS feeding_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    node_id VARCHAR(50) NOT NULL,
    feed_amount DOUBLE PRECISION,
    feed_level DOUBLE PRECISION,
    override_status BOOLEAN DEFAULT FALSE,
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS vision_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    node_id VARCHAR(50) NOT NULL,
    appetite_status VARCHAR(50),
    confidence_score DOUBLE PRECISION,
    image_url VARCHAR(255),
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for time-series performance
CREATE INDEX IF NOT EXISTS idx_water_quality_recorded_at ON water_quality_telemetry(recorded_at);
CREATE INDEX IF NOT EXISTS idx_water_quality_node_id ON water_quality_telemetry(node_id);

CREATE INDEX IF NOT EXISTS idx_feeding_logs_recorded_at ON feeding_logs(recorded_at);
CREATE INDEX IF NOT EXISTS idx_vision_logs_recorded_at ON vision_logs(recorded_at);
