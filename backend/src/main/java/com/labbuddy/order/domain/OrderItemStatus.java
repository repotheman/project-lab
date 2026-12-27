package com.labbuddy.order.domain;

public enum OrderItemStatus {
    BOOKED, IN_PROGRESS, COMPLETED;

    public OrderItemStatus advanceTo(OrderItemStatus next) {
        if ((this==BOOKED && next==IN_PROGRESS) || (this==IN_PROGRESS && next==COMPLETED)) return next;
        throw new IllegalArgumentException("Invalid internal order item transition");
    }
}
