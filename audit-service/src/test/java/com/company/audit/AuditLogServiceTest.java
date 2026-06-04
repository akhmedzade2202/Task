package com.company.audit;

import com.company.audit.entity.AuditLog;
import com.company.audit.repository.AuditLogRepository;
import com.company.audit.service.AuditLogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AuditLogServiceTest {

    @Mock
    private AuditLogRepository repository;

    @InjectMocks
    private AuditLogService service;

    private AuditLog sampleLog;

    @BeforeEach
    void setUp() {
        sampleLog = AuditLog.builder()
            .id(1L)
            .eventId("evt-001")
            .eventType(AuditLog.EventType.LOGIN_SUCCESS)
            .userId("user-abc")
            .email("test@test.com")
            .ipAddress("127.0.0.1")
            .build();
    }

    @Test
    void save_persistsAuditLog() {
        when(repository.save(any())).thenReturn(sampleLog);

        AuditLog result = service.save(sampleLog);

        assertThat(result.getEventId()).isEqualTo("evt-001");
        verify(repository).save(sampleLog);
    }

    @Test
    void eventAlreadyProcessed_returnsTrueWhenExists() {
        when(repository.existsByEventId("evt-001")).thenReturn(true);

        assertThat(service.eventAlreadyProcessed("evt-001")).isTrue();
    }

    @Test
    void eventAlreadyProcessed_returnsFalseWhenNotExists() {
        when(repository.existsByEventId("evt-999")).thenReturn(false);

        assertThat(service.eventAlreadyProcessed("evt-999")).isFalse();
    }

    @Test
    void search_withValidEventType_delegatesToRepository() {
        PageRequest pageable = PageRequest.of(0, 10);
        Page<AuditLog> mockPage = new PageImpl<>(List.of(sampleLog));
        when(repository.search(any(), any(), any(), any(), any())).thenReturn(mockPage);

        Page<AuditLog> result = service.search("user-abc", "LOGIN_SUCCESS", null, null, pageable);

        assertThat(result.getContent()).hasSize(1);
        verify(repository).search(eq("user-abc"), eq(AuditLog.EventType.LOGIN_SUCCESS), isNull(), isNull(), eq(pageable));
    }

    @Test
    void search_withInvalidEventType_returnsEmptyPage() {
        PageRequest pageable = PageRequest.of(0, 10);

        Page<AuditLog> result = service.search(null, "INVALID_TYPE", null, null, pageable);

        assertThat(result).isEmpty();
        verify(repository, never()).search(any(), any(), any(), any(), any());
    }

    @Test
    void search_withNullEventType_searchesAllTypes() {
        PageRequest pageable = PageRequest.of(0, 10);
        Page<AuditLog> mockPage = new PageImpl<>(List.of(sampleLog));
        when(repository.findAll(eq(pageable))).thenReturn(mockPage);

        Page<AuditLog> result = service.search(null, null, null, null, pageable);

        assertThat(result.getContent()).hasSize(1);
    }

    @Test
    void findByUserId_delegatesToRepository() {
        PageRequest pageable = PageRequest.of(0, 10);
        Page<AuditLog> mockPage = new PageImpl<>(List.of(sampleLog));
        when(repository.findByUserId("user-abc", pageable)).thenReturn(mockPage);

        Page<AuditLog> result = service.findByUserId("user-abc", pageable);

        assertThat(result.getContent()).hasSize(1);
        assertThat(result.getContent().get(0).getUserId()).isEqualTo("user-abc");
    }
}
