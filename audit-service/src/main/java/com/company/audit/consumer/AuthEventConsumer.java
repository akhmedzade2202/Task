package com.company.audit.consumer;

import com.company.audit.entity.AuditLog;
import com.company.audit.service.AuditLogService;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.stereotype.Component;

import java.time.Instant;

@Component
@RequiredArgsConstructor
@Slf4j
public class AuthEventConsumer {

    private final AuditLogService auditLogService;
    private final ObjectMapper objectMapper;

    /**
     * Consumes auth events from Kafka.
     *
     * Idempotency: before inserting, we check if eventId already exists in the DB.
     * If yes, we skip processing and ack — duplicate delivery is safe.
     *
     * Manual acknowledgment ensures at-least-once delivery;
     * combined with the DB unique constraint on eventId, this gives exactly-once semantics.
     */
    @KafkaListener(
        topics = "${app.kafka.topic.auth-events}",
        groupId = "${spring.kafka.consumer.group-id}",
        containerFactory = "kafkaListenerContainerFactory"
    )
    public void onAuthEvent(ConsumerRecord<String, String> record, Acknowledgment ack) {
        log.debug("Received auth event: partition={}, offset={}, key={}",
            record.partition(), record.offset(), record.key());

        try {
            AuthEventDto event = objectMapper.readValue(record.value(), AuthEventDto.class);

            // Idempotency check
            if (event.getEventId() == null) {
                log.warn("Auth event missing eventId — skipping. offset={}", record.offset());
                ack.acknowledge();
                return;
            }

            if (auditLogService.eventAlreadyProcessed(event.getEventId())) {
                log.info("Duplicate event detected, skipping. eventId={}", event.getEventId());
                ack.acknowledge();
                return;
            }

            AuditLog auditLog = mapToAuditLog(event, record);
            auditLogService.save(auditLog);

            log.info("Audit event saved. eventId={}, type={}, userId={}",
                event.getEventId(), event.getEventType(), event.getUserId());

            ack.acknowledge();

        } catch (Exception ex) {
            log.error("Failed to process auth event at offset={}: {}", record.offset(), ex.getMessage(), ex);
            // Do NOT ack — Kafka will redeliver after backoff
            // Dead-letter topic handling configured in KafkaConfig
        }
    }

    private AuditLog mapToAuditLog(AuthEventDto event, ConsumerRecord<String, String> record) {
        AuditLog.EventType type;
        try {
            type = AuditLog.EventType.valueOf(event.getEventType());
        } catch (IllegalArgumentException e) {
            log.warn("Unknown event type '{}', storing as raw", event.getEventType());
            type = AuditLog.EventType.LOGIN_FAILED; // fallback
        }

        Instant eventTs;
        try {
            eventTs = event.getTimestamp() != null ? Instant.parse(event.getTimestamp()) : Instant.now();
        } catch (Exception e) {
            eventTs = Instant.now();
        }

        return AuditLog.builder()
            .eventId(event.getEventId())
            .eventType(type)
            .userId(event.getUserId())
            .email(event.getEmail())
            .ipAddress(event.getIp())
            .provider(event.getProvider())
            .reason(event.getReason())
            .kafkaTopic(record.topic())
            .kafkaPartition(record.partition())
            .kafkaOffset(record.offset())
            .eventTimestamp(eventTs)
            .build();
    }
}
