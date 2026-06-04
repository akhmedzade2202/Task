package com.company.audit.controller;

import com.company.audit.entity.AuditLog;
import com.company.audit.service.AuditLogService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;

@RestController
@RequestMapping("/audit")
@RequiredArgsConstructor
public class AuditLogController {

    private final AuditLogService auditLogService;

    /**
     * Search audit logs with filters.
     * GET /audit/logs?userId=...&eventType=LOGIN_SUCCESS&from=...&to=...&page=0&size=20
     */
    @GetMapping("/logs")
    public ResponseEntity<Page<AuditLog>> searchLogs(
        @RequestParam(required = false) String userId,
        @RequestParam(required = false) String eventType,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size
    ) {
        if (size > 100) size = 100; // cap page size

        PageRequest pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<AuditLog> result = auditLogService.search(userId, eventType, from, to, pageable);
        return ResponseEntity.ok(result);
    }

    /**
     * Get logs for a specific user.
     * GET /audit/logs/user/{userId}
     */
    @GetMapping("/logs/user/{userId}")
    public ResponseEntity<Page<AuditLog>> getUserLogs(
        @PathVariable String userId,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size
    ) {
        if (size > 100) size = 100;
        PageRequest pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt"));
        return ResponseEntity.ok(auditLogService.findByUserId(userId, pageable));
    }

    @GetMapping("/health")
    public ResponseEntity<String> health() {
        return ResponseEntity.ok("audit-service OK");
    }
}
