package com.labbuddy.patient.exception;

import java.util.UUID;

public class DuplicateReview extends RuntimeException {
    public final UUID review;
    public DuplicateReview(UUID review) { this.review=review; }
}
