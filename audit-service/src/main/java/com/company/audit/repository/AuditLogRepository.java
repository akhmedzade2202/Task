package com.company.audit.repository;

import com.company.audit.entity.AuditLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Optional;

@Repository
public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {

    // Idempotency check — find by Kafka eventId
    Optional<AuditLog> findByEventId(String eventId);

    boolean existsByEventId(String eventId);

    Page<AuditLog> findByUserId(String userId, Pageable pageable);

    Page<AuditLog> findByEventType(AuditLog.EventType eventType, Pageable pageable);

    @Query("""
        SELECT a FROM AuditLog a
        WHERE (:userId IS NULL OR a.userId = :userId)
          AND (:eventType IS NULL OR a.eventType = :eventType)
          AND (:from IS NULL OR a.eventTimestamp >= :from)
          AND (:to IS NULL OR a.eventTimestamp <= :to)
        ORDER BY a.createdAt DESC
    """)
    Page<AuditLog> search(
        @Param("userId") String userId,
        @Param("eventType") AuditLog.EventType eventType,
        @Param("from") Instant from,
        @Param("to") Instant to,
        Pageable pageable
    );
}
