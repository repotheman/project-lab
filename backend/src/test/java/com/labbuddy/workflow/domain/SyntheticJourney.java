package com.labbuddy.workflow.domain;

import java.math.BigDecimal;
import java.nio.file.*;
import java.util.*;
import static com.labbuddy.workflow.domain.ManualOrder.*;
import static org.junit.jupiter.api.Assertions.*;

public final class SyntheticJourney {
    private SyntheticJourney() {}

    public static void run(UUID org,UUID branch,UUID patient,String patientNo) throws Exception {
        var site=new Site(org,branch);
        var booking=new Booking(site,patient,UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),"fixture-unit","XTS",new BigDecimal("10.00"));
        var reception=new Staff(site,UUID.randomUUID(),Set.of("order.create","invoice.create","payment.collect"),Set.of());
        var bench=new Staff(site,UUID.randomUUID(),Set.of("sample.collect","sample.receive","result.enter"),Set.of());
        var verifier=new Staff(site,UUID.randomUUID(),Set.of("result.verify"),Set.of(booking.testRevision()));
        var signer=new Staff(site,UUID.randomUUID(),Set.of("report.authorize"),Set.of(booking.testRevision()));
        var printer=new Staff(site,UUID.randomUUID(),Set.of("report.release","report.read"),Set.of());
        var order=new ManualOrder(reception,booking);
        var part=new Payment(UUID.randomUUID(),"XTS",new BigDecimal("3.75"));
        order.collectPayment(reception,part);
        assertEquals(part,order.collectPayment(reception,part));
        assertEquals(new BigDecimal("6.25"),order.outstanding());
        assertThrows(IllegalArgumentException.class,()->order.collectPayment(reception,
            new Payment(UUID.randomUUID(),"XTS",new BigDecimal("6.26"))));
        order.collectPayment(reception,new Payment(UUID.randomUUID(),"XTS",order.outstanding()));
        assertEquals(0,order.outstanding().signum());
        var sample=booking.specimen();
        assertThrows(IllegalArgumentException.class,()->order.collect(bench,UUID.randomUUID(),sample));
        order.collect(bench,patient,sample);
        assertThrows(IllegalArgumentException.class,()->order.receive(bench,UUID.randomUUID()));
        order.receive(bench,sample);
        assertThrows(IllegalArgumentException.class,()->order.enter(bench,sample,BigDecimal.ONE,"wrong"));
        var old=order.enter(bench,sample,BigDecimal.ONE,booking.unit());
        var value=order.enter(bench,sample,new BigDecimal("2.300"),booking.unit());
        assertThrows(IllegalStateException.class,()->order.submit(bench,old.revision()));
        order.submit(bench,value.revision());
        assertThrows(IllegalStateException.class,()->order.release(printer,value.revision()));
        assertThrows(SecurityException.class,()->order.verify(
            new Staff(site,bench.person(),Set.of("result.verify"),Set.of()),value.revision()));
        order.verify(verifier,value.revision());
        assertThrows(IllegalStateException.class,()->order.authorize(signer,old.revision()));
        order.authorize(signer,value.revision());
        var report=order.release(printer,value.revision());
        assertSame(report,order.release(printer,value.revision()));
        assertThrows(IllegalStateException.class,()->order.enter(bench,sample,BigDecimal.ZERO,booking.unit()));
        for (var foreign:List.of(new Site(UUID.randomUUID(),branch),new Site(org,UUID.randomUUID())))
            assertThrows(SecurityException.class,()->order.printSnapshot(
                new Staff(foreign,printer.person(),printer.permissions(),Set.of())));
        assertThrows(SecurityException.class,()->order.printSnapshot(bench));
        var snapshot=order.printSnapshot(printer);
        assertEquals(patient,snapshot.booking().patient());
        assertEquals(value,snapshot.authorized());
        assertEquals(2,order.audit().stream().filter(e->e.action().equals("PAYMENT")).count());
        // Only this test fixture emits a printable proof. No patient names, credentials or live file route.
        var html="""
            <!doctype html><html lang="en"><meta charset="utf-8"><title>Synthetic laboratory report</title>
            <style>@page {size:A4;margin:20mm} body{font:15px/1.6 sans-serif;color:#18324a}
            header{border-bottom:3px solid #09766b} strong{color:#953418} table{width:100%%;text-align:left}
            th,td{padding:12px;border-bottom:1px solid #abbac1} footer{margin-top:40px}</style>
            <header><strong>SYNTHETIC TEST ONLY · NO CLINICAL USE</strong><h1>LabBuddy laboratory rehearsal</h1></header>
            <p>Patient %s<br>Order %s<br>Specimen %s</p>
            <table><thead><tr><th>Test</th><th>Manual value</th><th>Unit</th></tr></thead>
            <tbody><tr><td>Synthetic parameter</td><td>%s</td><td>fixture-unit</td></tr></tbody></table>
            <p>Result revision %s<br>Simulated verifier %s<br>Simulated authorizer %s</p>
            <footer>Report %s<br>Simulated release %s<br><strong>NO CLINICAL USE</strong></footer></html>
            """.formatted(patientNo.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;"),
                booking.order(),sample,snapshot.authorized().value().toPlainString(),snapshot.authorized().revision(),
                snapshot.verifier(),snapshot.authorizer(),snapshot.id(),snapshot.releasedAt());
        Files.writeString(Path.of("target","synthetic-report.html"),html);
    }
}
