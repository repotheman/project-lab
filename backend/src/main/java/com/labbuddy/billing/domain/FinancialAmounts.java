package com.labbuddy.billing.domain;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class FinancialAmounts {
    private FinancialAmounts() {}

    public static BigDecimal parse(String value, int scale) {
        if (value == null || !value.matches("-?(0|[1-9][0-9]{0,17})(\\.[0-9]{1,6})?"))
            throw new IllegalArgumentException("Enter a plain decimal amount");
        var amount = new BigDecimal(value);
        if (amount.scale() > scale) throw new IllegalArgumentException("Unsupported currency precision");
        return amount.setScale(scale);
    }

    public static Charge charge(BigDecimal rate, BigDecimal discount, BigDecimal taxRate, boolean inclusive,
                                int scale, RoundingMode rounding) {
        if (rate.signum()<0 || discount.signum()<0 || discount.compareTo(rate)>0)
            throw new IllegalArgumentException("Invalid discount or price");
        var net = rate.subtract(discount);
        var numerator = net.multiply(taxRate);
        var divisor = inclusive ? BigDecimal.valueOf(100).add(taxRate) : BigDecimal.valueOf(100);
        var tax = numerator.divide(divisor, scale, rounding);
        return new Charge(rate, discount, tax, inclusive ? net : net.add(tax));
    }

    public record Charge(BigDecimal gross, BigDecimal discount, BigDecimal tax, BigDecimal total) {}

    public static Balance balance(BigDecimal issued, BigDecimal adjustment, BigDecimal paid, BigDecimal refunded) {
        var billed=issued.add(adjustment);
        var net=paid.subtract(refunded);
        var due=billed.subtract(net);
        if (net.signum()<0 || due.signum()<0) throw new IllegalArgumentException("Invalid financial balance");
        return new Balance(issued,adjustment,billed,paid,refunded,net,due,
            due.signum()==0 ? "PAID" : net.signum()==0 ? "UNPAID" : "PARTIALLY_PAID");
    }

    public record Balance(BigDecimal original, BigDecimal adjustment, BigDecimal billed, BigDecimal paid,
                          BigDecimal refunded, BigDecimal net, BigDecimal due, String state) {}
}
