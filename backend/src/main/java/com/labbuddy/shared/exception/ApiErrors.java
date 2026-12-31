package com.labbuddy.shared.exception;

import java.io.IOException;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.slf4j.MDC;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import tools.jackson.databind.json.JsonMapper;

@RestControllerAdvice
public class ApiErrors {
    private final JsonMapper mapper;

    ApiErrors(JsonMapper mapper) {
        this.mapper = mapper;
    }

    static ProblemDetail problem(HttpStatus status) {
        var body = ProblemDetail.forStatus(status);
        body.setProperty("code", status.name());
        body.setProperty("correlationId", MDC.get("correlationId"));
        return body;
    }

    public void write(HttpServletResponse response, HttpStatus status) throws IOException {
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        mapper.writeValue(response.getOutputStream(), problem(status));
    }

    @ExceptionHandler(Exception.class)
    ProblemDetail handle(Exception error, HttpServletResponse response) {
        HttpStatus status = error instanceof ErrorResponse web && web.getStatusCode().is4xxClientError()
            ? HttpStatus.valueOf(web.getStatusCode().value()) : HttpStatus.INTERNAL_SERVER_ERROR;
        if (error instanceof HttpMessageNotReadableException) status = HttpStatus.BAD_REQUEST;
        if (error instanceof org.springframework.web.method.annotation.MethodArgumentTypeMismatchException)
            status = HttpStatus.BAD_REQUEST;
        if (error instanceof org.springframework.dao.DataAccessException data &&
                data.getMostSpecificCause() instanceof java.sql.SQLException sql && sql.getSQLState()!=null)
            status = switch (sql.getSQLState()) {
                case "42501" -> HttpStatus.FORBIDDEN;
                case "P0002" -> HttpStatus.NOT_FOUND;
                case "23505","40001","40P01" -> HttpStatus.CONFLICT;
                case "23514" -> HttpStatus.UNPROCESSABLE_CONTENT;
                default -> HttpStatus.INTERNAL_SERVER_ERROR;
            };
        if (error instanceof MethodArgumentNotValidException) status = HttpStatus.UNPROCESSABLE_CONTENT;
        if (status == HttpStatus.TOO_MANY_REQUESTS && error instanceof ErrorResponse web)
            response.setHeader("Retry-After", web.getHeaders().getFirst("Retry-After"));
        if (error instanceof org.springframework.web.server.ResponseStatusException unavailable
                && unavailable.getStatusCode().value()==503 && "REPORT_UNAVAILABLE".equals(unavailable.getReason()))
            status = HttpStatus.SERVICE_UNAVAILABLE;
        ProblemDetail body = problem(status);
        if (status==HttpStatus.FORBIDDEN && error instanceof org.springframework.dao.DataAccessException data
                && data.getMostSpecificCause() instanceof java.sql.SQLException sql && sql.getMessage()!=null) {
            for (String code : java.util.List.of("BOOKING_APPROVAL_AUTHORITY_REVOKED","BOOKING_APPROVAL_WRONG_SUBMITTER",
                    "BOOKING_APPROVAL_REQUIRES_DISTINCT_PEOPLE","FINANCE_APPROVAL_REQUIRED")) {
                if (sql.getMessage().startsWith("ERROR: "+code)) body.setProperty("code",code);
            }
        }
        if (error instanceof org.springframework.web.server.ResponseStatusException rse
                && rse.getReason() != null
                && (rse.getReason().matches("(FINANCE|BOOKING|SPECIMEN|RESULT|CLINICAL|REPORT)_[A-Z_]{3,50}") || java.util.Set.of("FRESH_MFA_REQUIRED", "MFA_REQUIRED", "SELF_TARGET_FORBIDDEN",
                    "REFERENCE_INTERVAL_OVERLAP", "FORMULA_MISSING_INPUT", "FORMULA_UNEXPECTED_INPUT",
                    "FORMULA_ZERO_DIVISOR", "FORMULA_INEXACT_DIVISION", "FORMULA_PRECISION",
                    "RECEPTION_SELECTION_UNAVAILABLE", "RECEPTION_DUPLICATE_SELECTION",
                    "RECEPTION_OVERLAPPING_SELECTION", "RECEPTION_TOO_MANY_COMPONENTS",
                    "ESTIMATE_HISTORY_FILTER_INVALID", "ESTIMATE_DRAFT_CHANGED_OR_CANCELLED",
                    "ESTIMATE_ADOPTION_CHANGED").contains(rse.getReason()))) {
            body.setProperty("code", rse.getReason());
        }
        return body;
    }
}
