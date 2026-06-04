-- V1__create_audit_logs.sql
-- Initial schema for audit log microservice

CREATE TABLE IF NOT EXISTS audit_logs (
    id               BIGSERIAL PRIMARY KEY,
    event_id         VARCHAR(36)  NOT NULL UNIQUE,   -- Kafka event UUID (idempotency key)
    event_type       VARCHAR(50)  NOT NULL,
    user_id          VARCHAR(255),
    email            VARCHAR(320),
    ip_address       VARCHAR(45),
    provider         VARCHAR(50),
    reason           TEXT,
    metadata         JSONB,
    kafka_topic      VARCHAR(255),
    kafka_partition  INTEGER,
    kafka_offset     BIGINT,
    event_timestamp  TIMESTAMPTZ,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_audit_user_id     ON audit_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_audit_event_type  ON audit_logs (event_type);
CREATE INDEX IF NOT EXISTS idx_audit_created_at  ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_event_ts    ON audit_logs (event_timestamp DESC);

COMMENT ON TABLE  audit_logs              IS 'Immutable log of all authentication events';
COMMENT ON COLUMN audit_logs.event_id     IS 'UUID from Kafka message — unique constraint ensures idempotency';
COMMENT ON COLUMN audit_logs.event_type   IS 'LOGIN_SUCCESS | LOGIN_FAILED | LOGOUT | TOKEN_REFRESH | ACCOUNT_LOCKED';
COMMENT ON COLUMN audit_logs.kafka_offset IS 'Kafka consumer offset for traceability';
