package com.company.audit.service;

import com.company.audit.entity.AuditLog;
import com.company.audit.repository.AuditLogRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Service
@RequiredArgsConstructor
@Slf4j
public class AuditLogService {

    private final AuditLogRepository repository;

    /**
     * Save an audit log entry.
     * The unique DB constraint on eventId provides a final safety net
     * against duplicate inserts beyond our consumer-side check.
     */
    @Transactional
    public AuditLog save(AuditLog auditLog) {
        try {
            return repository.save(auditLog);
        } catch (DataIntegrityViolationException ex) {
            log.warn("Duplicate eventId on insert, ignoring: {}", auditLog.getEventId());
            return repository.findByEventId(auditLog.getEventId()).orElseThrow();
        }
    }

    @Transactional(readOnly = true)
    public boolean eventAlreadyProcessed(String eventId) {
        return repository.existsByEventId(eventId);
    }

    @Transactional(readOnly = true)
    public Page<AuditLog> search(
            String userId,
            String eventType,
            Instant from,
            Instant to,
            Pageable pageable
    ) {
        AuditLog.EventType type = null;
        if (eventType != null && !eventType.isBlank()) {
            try {
                type = AuditLog.EventType.valueOf(eventType.toUpperCase());
            } catch (IllegalArgumentException e) {
                return Page.empty(pageable);
            }
        }

        // PostgreSQL null tip problemi üçün ayrı metodlar istifadə et
        if (userId == null && type == null && from == null && to == null) {
            return repository.findAll(pageable);
        }

        return repository.search(userId, type, from, to, pageable);
    }

    @Transactional(readOnly = true)
    public Page<AuditLog> findByUserId(String userId, Pageable pageable) {
        return repository.findByUserId(userId, pageable);
    }
}
