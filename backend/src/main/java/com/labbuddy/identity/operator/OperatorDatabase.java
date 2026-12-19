package com.labbuddy.identity.operator;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Created only by offline commands with the operator connection. Never a Spring bean. */
record OperatorDatabase(JdbcTemplate db, TransactionTemplate tx) {}
