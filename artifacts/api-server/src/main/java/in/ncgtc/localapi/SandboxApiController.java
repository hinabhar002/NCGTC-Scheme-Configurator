package in.ncgtc.localapi;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/sandbox/v1/schemes/{schemeCode}")
public class SandboxApiController {
  @PostMapping("/applications")
  public ResponseEntity<Map<String, Object>> createApplication(
      @PathVariable String schemeCode,
      @RequestBody(required = false) Map<String, Object> body
  ) {
    ResponseEntity<Map<String, Object>> invalid = require(body, "applicationId");
    if (invalid != null) return invalid;
    String applicationId = String.valueOf(body.get("applicationId"));
    return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
        "applicationId", applicationId,
        "schemeCode", schemeCode,
        "guaranteeReference", "SANDBOX-" + schemeCode + "-001",
        "status", "submitted",
        "receivedAt", Instant.now().toString(),
        "sandbox", true
    ));
  }

  @GetMapping("/applications/{applicationId}")
  public Map<String, Object> applicationStatus(
      @PathVariable String schemeCode,
      @PathVariable String applicationId
  ) {
    return Map.of(
        "applicationId", applicationId,
        "schemeCode", schemeCode,
        "guaranteeReference", "SANDBOX-GRT-001",
        "status", "approved",
        "coveragePercentage", 75,
        "lastUpdated", Instant.now().toString(),
        "sandbox", true
    );
  }

  @PostMapping("/applications/{applicationId}/submit")
  public Map<String, Object> submitApplication(
      @PathVariable String schemeCode,
      @PathVariable String applicationId
  ) {
    return Map.of(
        "applicationId", applicationId,
        "schemeCode", schemeCode,
        "status", "under_review",
        "submittedAt", Instant.now().toString(),
        "sandbox", true
    );
  }

  @PostMapping("/disbursements")
  public ResponseEntity<Map<String, Object>> createDisbursement(
      @RequestBody(required = false) Map<String, Object> body
  ) {
    ResponseEntity<Map<String, Object>> invalid = require(body, "disbursementId", "guaranteeReference", "amount", "disbursedOn");
    if (invalid != null) return invalid;
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("disbursementId", String.valueOf(body.get("disbursementId")));
    result.put("guaranteeReference", String.valueOf(body.get("guaranteeReference")));
    result.put("amount", numberValue(body.get("amount")));
    result.put("status", "received");
    result.put("receivedAt", Instant.now().toString());
    result.put("sandbox", true);
    return ResponseEntity.status(HttpStatus.CREATED).body(result);
  }

  @GetMapping("/disbursements/{disbursementId}")
  public Map<String, Object> disbursementStatus(@PathVariable String disbursementId) {
    return Map.of(
        "disbursementId", disbursementId,
        "amount", 420000,
        "status", "verified",
        "verifiedAt", Instant.now().toString(),
        "exceptions", List.of(),
        "sandbox", true
    );
  }

  @PostMapping("/disbursements/{disbursementId}/confirm")
  public ResponseEntity<Map<String, Object>> confirmDisbursement(
      @PathVariable String disbursementId,
      @RequestBody(required = false) Map<String, Object> body
  ) {
    ResponseEntity<Map<String, Object>> invalid = require(body, "confirmedBy");
    if (invalid != null) return invalid;
    return ResponseEntity.ok(Map.of(
        "disbursementId", disbursementId,
        "status", "verified",
        "confirmedAt", Instant.now().toString(),
        "sandbox", true
    ));
  }

  private ResponseEntity<Map<String, Object>> require(Map<String, Object> body, String... fields) {
    List<String> missing = java.util.Arrays.stream(fields)
        .filter(field -> body == null || body.get(field) == null || String.valueOf(body.get(field)).isBlank())
        .toList();
    if (missing.isEmpty()) return null;
    return ResponseEntity.badRequest().body(Map.of(
        "error", "validation_error",
        "message", "Complete the required fields and try again.",
        "missing", missing
    ));
  }

  private Object numberValue(Object value) {
    try {
      return value instanceof Number ? value : Double.valueOf(String.valueOf(value));
    } catch (NumberFormatException ignored) {
      return value;
    }
  }
}
