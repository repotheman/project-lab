package com.labbuddy.workflow.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

/**
 * Isolated single-item workflow. Trusted adapters must resolve context, rights, qualifications,
 * approved revisions and exact invoice totals before use. No live persistence or publication.
 */
public final class ManualOrder {
    public record Site(UUID organization, UUID branch) {
        public Site { Objects.requireNonNull(organization); Objects.requireNonNull(branch); }
    }
    public record Staff(Site site, UUID person, Set<String> permissions, Set<UUID> eligibleTests) {
        public Staff {
            Objects.requireNonNull(site);
            Objects.requireNonNull(person);
            permissions=Set.copyOf(permissions);
            eligibleTests=Set.copyOf(eligibleTests);
        }
    }
    public record Booking(Site site, UUID patient, UUID visit, UUID order, UUID invoice, UUID specimen,
                          UUID testRevision, UUID priceRevision, String unit, String currency, BigDecimal total) {
        public Booking {
            Objects.requireNonNull(site);
            if (Set.of(patient,visit,order,invoice,specimen,testRevision,priceRevision).size()!=7
                    || unit.isBlank() || currency.isBlank() || total.signum()<0) throw new IllegalArgumentException();
        }
    }
    public record Payment(UUID id, String currency, BigDecimal amount) {}
    public record Result(UUID revision,UUID specimen,BigDecimal value,String unit) {}
    public record Report(UUID id, Booking booking, Result authorized, UUID verifier, UUID authorizer,
                         UUID releasedBy, Instant releasedAt) {}
    public record Event(UUID person,String action,UUID subject,Instant at) {}
    private enum Stage { PLANNED, COLLECTED, RECEIVED, DRAFT, SUBMITTED, VERIFIED, AUTHORIZED, RELEASED }

    private final Booking booking;
    private final Map<UUID,Payment> payments=new LinkedHashMap<>();
    private final List<Result> revisions=new ArrayList<>();
    private final List<Event> events=new ArrayList<>();
    private Stage stage=Stage.PLANNED;
    private UUID verifier, authorizer;
    private Report report;

    public ManualOrder(Staff actor, Booking booking) {
        this.booking=Objects.requireNonNull(booking);
        require(actor,"order.create");
        require(actor,"invoice.create");
        log(actor,"BOOKED",booking.order);
        log(actor,"INVOICED",booking.invoice);
    }

    public synchronized BigDecimal outstanding() {
        return booking.total.subtract(payments.values().stream().map(Payment::amount).reduce(BigDecimal.ZERO,BigDecimal::add));
    }

    public synchronized Payment collectPayment(Staff actor, Payment payment) {
        require(actor,"payment.collect");
        Objects.requireNonNull(payment.id);
        var prior=payments.get(payment.id);
        if (prior!=null && prior.equals(payment)) return prior;
        if (prior!=null || !booking.currency.equals(payment.currency) || payment.amount.signum()<=0
                || payment.amount.compareTo(outstanding())>0) throw new IllegalArgumentException("Invalid payment");
        payments.put(payment.id,payment);
        log(actor,"PAYMENT",payment.id);
        return payment;
    }

    public synchronized void collect(Staff actor, UUID patient, UUID specimen) {
        require(actor,"sample.collect");
        if (!booking.patient.equals(patient) || !booking.specimen.equals(specimen)) throw new IllegalArgumentException();
        advance(actor,Stage.PLANNED,Stage.COLLECTED,specimen);
    }

    public synchronized void receive(Staff actor,UUID specimen) {
        require(actor,"sample.receive");
        if (!booking.specimen.equals(specimen)) throw new IllegalArgumentException();
        advance(actor,Stage.COLLECTED,Stage.RECEIVED,specimen);
    }

    public synchronized Result enter(Staff actor,UUID specimen,BigDecimal value,String unit) {
        require(actor,"result.enter");
        if (stage!=Stage.RECEIVED && stage!=Stage.DRAFT) throw new IllegalStateException();
        if (!booking.specimen.equals(specimen) || !booking.unit.equals(unit)) throw new IllegalArgumentException();
        var result=new Result(UUID.randomUUID(),specimen,Objects.requireNonNull(value),unit);
        revisions.add(result);
        advance(actor,stage,Stage.DRAFT,result.revision);
        return result;
    }

    public synchronized void submit(Staff actor,UUID revision) {
        require(actor,"result.enter");
        current(revision);
        advance(actor,Stage.DRAFT,Stage.SUBMITTED,revision);
    }

    public synchronized void verify(Staff actor,UUID revision) {
        clinical(actor,"result.verify",revision);
        advance(actor,Stage.SUBMITTED,Stage.VERIFIED,revision);
        verifier=actor.person;
    }

    public synchronized void authorize(Staff actor,UUID revision) {
        clinical(actor,"report.authorize",revision);
        advance(actor,Stage.VERIFIED,Stage.AUTHORIZED,revision);
        authorizer=actor.person;
    }

    public synchronized Report release(Staff actor,UUID revision) {
        require(actor,"report.release");
        current(revision);
        if (report!=null) return report;
        UUID id=UUID.randomUUID();
        advance(actor,Stage.AUTHORIZED,Stage.RELEASED,id);
        report=new Report(id,booking,revisions.getLast(),verifier,authorizer,actor.person,events.getLast().at);
        return report;
    }

    public synchronized Report printSnapshot(Staff actor) {
        require(actor,"report.read");
        if (report==null) throw new IllegalStateException();
        log(actor,"PRINT_SNAPSHOT",report.id);
        return report;
    }

    public synchronized List<Event> audit() { return List.copyOf(events); }
    private void clinical(Staff actor,String permission,UUID revision) {
        require(actor,permission);
        if (!actor.eligibleTests.contains(booking.testRevision)) throw new SecurityException();
        current(revision);
    }
    private void current(UUID revision) {
        if (revisions.isEmpty() || !revisions.getLast().revision.equals(revision)) throw new IllegalStateException();
    }
    private void require(Staff actor,String code) {
        if (!booking.site.equals(actor.site) || !actor.permissions.contains(code)) throw new SecurityException();
    }
    private void advance(Staff actor,Stage expected,Stage next,UUID subject) {
        if (stage!=expected) throw new IllegalStateException();
        stage=next;
        log(actor,next.name(),subject);
    }
    private void log(Staff actor,String action,UUID subject) {
        events.add(new Event(actor.person,action,subject,Instant.now()));
    }
}
