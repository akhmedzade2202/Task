package com.company.audit;

import com.company.audit.consumer.AuthEventConsumer;
import com.company.audit.entity.AuditLog;
import com.company.audit.service.AuditLogService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.kafka.support.Acknowledgment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AuthEventConsumerTest {

    @Mock
    private AuditLogService auditLogService;

    @Mock
    private Acknowledgment ack;

    private AuthEventConsumer consumer;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        objectMapper.registerModule(new JavaTimeModule());
        consumer = new AuthEventConsumer(auditLogService, objectMapper);
    }

    private ConsumerRecord<String, String> record(String value) {
        return new ConsumerRecord<>("auth.events", 0, 0L, "key", value);
    }

    @Test
    void onAuthEvent_savesLoginSuccess() throws Exception {
        String payload = """
            {
              "eventId": "evt-001",
              "eventType": "LOGIN_SUCCESS",
              "timestamp": "2024-01-01T12:00:00Z",
              "userId": "user-123",
              "email": "user@test.com",
              "ip": "10.0.0.1"
            }
            """;

        when(auditLogService.eventAlreadyProcessed("evt-001")).thenReturn(false);
        when(auditLogService.save(any())).thenAnswer(i -> i.getArgument(0));

        consumer.onAuthEvent(record(payload), ack);

        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogService).save(captor.capture());
        verify(ack).acknowledge();

        AuditLog saved = captor.getValue();
        assertThat(saved.getEventId()).isEqualTo("evt-001");
        assertThat(saved.getEventType()).isEqualTo(AuditLog.EventType.LOGIN_SUCCESS);
        assertThat(saved.getUserId()).isEqualTo("user-123");
        assertThat(saved.getIpAddress()).isEqualTo("10.0.0.1");
    }

    @Test
    void onAuthEvent_skipsDuplicateEvent() {
        String payload = """
            {"eventId": "evt-dup", "eventType": "LOGOUT", "timestamp": "2024-01-01T12:00:00Z"}
            """;

        when(auditLogService.eventAlreadyProcessed("evt-dup")).thenReturn(true);

        consumer.onAuthEvent(record(payload), ack);

        verify(auditLogService, never()).save(any());
        verify(ack).acknowledge(); // still ack to not reprocess
    }

    @Test
    void onAuthEvent_skipsEventWithNoEventId() {
        String payload = """
            {"eventType": "LOGIN_FAILED", "timestamp": "2024-01-01T12:00:00Z"}
            """;

        consumer.onAuthEvent(record(payload), ack);

        verify(auditLogService, never()).save(any());
        verify(auditLogService, never()).eventAlreadyProcessed(any());
        verify(ack).acknowledge();
    }

    @Test
    void onAuthEvent_doesNotAckOnProcessingException() {
        String payload = """
            {"eventId": "evt-err", "eventType": "LOGIN_SUCCESS", "timestamp": "2024-01-01T12:00:00Z"}
            """;

        when(auditLogService.eventAlreadyProcessed("evt-err")).thenReturn(false);
        when(auditLogService.save(any())).thenThrow(new RuntimeException("DB error"));

        consumer.onAuthEvent(record(payload), ack);

        verify(ack, never()).acknowledge(); // message will be redelivered
    }

    @Test
    void onAuthEvent_handlesInvalidJson() {
        consumer.onAuthEvent(record("not-valid-json"), ack);

        verify(auditLogService, never()).save(any());
        verify(ack, never()).acknowledge(); // will go to DLT after retries
    }

    @Test
    void onAuthEvent_handlesLoginFailed() {
        String payload = """
            {
              "eventId": "evt-fail",
              "eventType": "LOGIN_FAILED",
              "timestamp": "2024-01-01T12:00:00Z",
              "email": "bad@test.com",
              "ip": "1.2.3.4",
              "reason": "Invalid credentials"
            }
            """;

        when(auditLogService.eventAlreadyProcessed("evt-fail")).thenReturn(false);
        when(auditLogService.save(any())).thenAnswer(i -> i.getArgument(0));

        consumer.onAuthEvent(record(payload), ack);

        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogService).save(captor.capture());

        AuditLog saved = captor.getValue();
        assertThat(saved.getEventType()).isEqualTo(AuditLog.EventType.LOGIN_FAILED);
        assertThat(saved.getReason()).isEqualTo("Invalid credentials");
    }
}
