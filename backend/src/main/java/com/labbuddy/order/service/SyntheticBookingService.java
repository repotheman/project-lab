package com.labbuddy.order.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.billing.dto.FinancialModels.InvoiceIssue;
import com.labbuddy.billing.dto.FinancialModels.IssuedEstimate;
import com.labbuddy.billing.service.FinancialService;
import com.labbuddy.billing.service.FinancialService.BookingCorrection;
import com.labbuddy.order.dto.BookingModels.Confirmation;
import com.labbuddy.order.dto.BookingModels.Cancellation;
import com.labbuddy.order.dto.BookingModels.CancellationApproval;
import com.labbuddy.order.dto.BookingModels.EstimateTerms;
import com.labbuddy.order.dto.BookingModels.EstimateSuccessor;
import com.labbuddy.order.dto.BookingModels.Order;
import com.labbuddy.order.dto.BookingModels.OrderDetail;
import com.labbuddy.order.dto.BookingModels.Readiness;
import com.labbuddy.order.dto.BookingModels.Quote;
import com.labbuddy.order.dto.BookingModels.Receipt;
import com.labbuddy.order.dto.BookingModels.Request;
import com.labbuddy.order.dto.BookingModels.Requirement;
import com.labbuddy.order.repository.SyntheticBookingRepository;
import com.labbuddy.order.domain.OrderCancellation;
import com.labbuddy.order.domain.OrderCancellation.Evidence;
import com.labbuddy.order.domain.OrderItemStatus;
import com.labbuddy.patient.service.PatientService;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.service.EstimateDraftService;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.security.MessageDigest;
import java.math.BigDecimal;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
@ConditionalOnProperty(name={"labbuddy.booking.synthetic-enabled","labbuddy.billing.synthetic-enabled",
    "labbuddy.reception.synthetic-enabled"},havingValue="true")
public record SyntheticBookingService(TenantTransactions tx, SyntheticBookingRepository bookings,
                                      PatientService patients, EstimateDraftService reception, FinancialService finance,
                                      IdempotencyService replay, AuditService audit, Clock clock, JsonMapper json) {
    public boolean available(SessionAccess user, UUID revision) {
        return tx.execute(user,revision,"order.create",false,scope->
            bookings.samplePrefix(scope).isPresent() && tx.hasEnrolledMfa()
                && List.of("patient.read","catalog.read","price.read","invoice.create","invoice.read").stream()
                    .allMatch(code->tx.hasPermission(user,revision,code,false)));
    }

    public Quote quote(SessionAccess user, UUID revision, Request request) {
        return tx.execute(user,revision,"order.create",false,scope->{
            String prefix=authorize(scope,user,revision,request);
            return review(scope,user,revision,request,prefix,false).quote();
        });
    }

    public EstimateResponse createSuccessor(SessionAccess user, UUID revision, UUID source, UUID key,
                                             EstimateSuccessor input) {
        return tx.execute(user,revision,"estimate.create",false,scope->{
            for (String code : List.of("estimate.read","catalog.read","price.read")) require(user,revision,code);
            bookings.samplePrefix(scope).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (bookings.hasComposition(scope,input.selections())) require(user,revision,"package.read");
            UUID estimate=replay.once(scope,"synthetic-booking/estimate-successor/"+source,key,
                json.writeValueAsBytes(input),()->{
                    UUID root=bookings.estimateRoot(scope,source);
                    requireAvailable(finance.issuedWithinBooking(scope,root,true));
                    var issued=requireAvailable(finance.issuedWithinBooking(scope,source,true));
                    if (issued.draftRevision()!=input.expectedRevision())
                        throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_ESTIMATE_UNAVAILABLE");
                    if (input.selections().size()!=issuedSelections(issued).size()
                        || reception.financeSelections(scope,input.selections(),clock.instant()).size()!=input.selections().size())
                        throw invalid("BOOKING_SUCCESSOR_SELECTION_UNAVAILABLE");
                    var draft=reception.createSuccessor(scope,input.selections());
                    bookings.linkEstimate(scope,draft.estimateId(),source);
                    audit.append(scope,"SYNTHETIC_SUCCESSOR_ESTIMATE_CREATED","estimate",draft.estimateId());
                    return draft.estimateId();
                });
            return reception.financeDraft(scope,estimate,false);
        });
    }

    public Receipt confirm(SessionAccess user, UUID revision, UUID key, Confirmation confirmation) {
        return tx.execute(user,revision,"order.create",false,scope->{
            var request=confirmation.booking();
            String prefix=authorize(scope,user,revision,request);
            UUID order=replay.once(scope,"synthetic-booking/confirm",key,json.writeValueAsBytes(confirmation),()->{
                var review=review(scope,user,revision,request,prefix,true);
                if (!review.quote().digest().equals(confirmation.digest()))
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_QUOTE_CHANGED");
                var estimate=review.quote().estimate();
                if (estimate!=null && (!confirmation.agreement()
                    || confirmation.acceptedExpiry()!="EXPIRED".equals(estimate.state())
                    || confirmation.acceptedChangedTerms()!=estimate.changed()))
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_ESTIMATE_AGREEMENT_REQUIRED");
                UUID booked=persist(scope,user,revision,request,review,prefix);
                if (estimate!=null) bookings.convert(scope,booked,confirmation);
                return booked;
            });
            return bookings.receipt(scope,order).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        });
    }

    public List<Order> orders(SessionAccess user, UUID revision, Boolean urgent, int page) {
        verifyPage(page);
        return tx.execute(user,revision,"order.read",false,scope->bookings.orders(scope,null,urgent,page));
    }

    public OrderDetail order(SessionAccess user, UUID revision, UUID id) {
        return tx.execute(user,revision,"order.read",false,scope->{
            var order=bookings.order(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            UUID invoice=tx.hasPermission(user,revision,"invoice.read",false)
                ? bookings.receipt(scope,id).map(Receipt::invoice).orElse(null) : null;
            return new OrderDetail(order,bookings.items(scope,id),invoice);
        });
    }

    public List<Order> visits(SessionAccess user, UUID revision, UUID patient, int page) {
        verifyPage(page);
        return tx.execute(user,revision,"visit.read",false,scope->{
            patients.verifyBookingReferences(user,revision,scope,patient,null);
            return bookings.orders(scope,patient,null,page);
        });
    }

    public Order cancel(SessionAccess user, UUID revision, UUID id, UUID key, Cancellation input) {
        return tx.executeFreshTotp(user,revision,"order.cancel",false,scope->{
            require(user,revision,"order.read");
            require(user,revision,"invoice.read");
            if (!tx.hasFreshTotpPermission(user,revision,input.item()==null ? "invoice.cancel" : "invoice.correct"))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FRESH_MFA_REQUIRED");
            replay.once(scope,"synthetic-booking/cancel/"+id,key,json.writeValueAsBytes(input),()->{
                bookings.lockOrder(scope,id);
                UUID test=cancellationTarget(scope,id,input.item());
                var receipt=bookings.receipt(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
                if (!bookings.hasBoundCancellationApproval(scope,input.approval(),id,input.item()))
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FINANCE_APPROVAL_REQUIRED");
                finance.cancelWithinBooking(scope,user,revision,receipt.invoice(),test,input.expectedInvoiceVersion(),
                    input.reason().strip(),input.approval(),()->bookings.cancellation(scope,id,input));
                audit.append(scope,"SYNTHETIC_BOOKING_CANCELLED","synthetic_order",id);
                return id;
            });
            return bookings.order(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        });
    }

    public BookingCorrection reviewCancellation(SessionAccess user, UUID revision, UUID id, UUID item) {
        return tx.execute(user,revision,"order.read",false,scope->{
            require(user,revision,"invoice.read");
            if (!tx.hasPermission(user,revision,"invoice.cancel.approve",false)) {
                require(user,revision,"order.cancel");
                require(user,revision,item==null ? "invoice.cancel" : "invoice.correct");
            }
            UUID test=cancellationTarget(scope,id,item);
            var receipt=bookings.receipt(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            return finance.reviewBookingCancellation(scope,receipt.invoice(),test);
        });
    }

    public UUID issueCancellationApproval(SessionAccess user, UUID revision, UUID id, UUID key,
                                          CancellationApproval input) {
        return tx.executeFreshTotp(user,revision,"invoice.cancel.approve",false,scope->{
            require(user,revision,"order.read");
            require(user,revision,"invoice.read");
            return replay.once(scope,"synthetic-booking/cancel-approval/"+id,key,json.writeValueAsBytes(input),()->{
                bookings.lockOrder(scope,id);
                UUID test=cancellationTarget(scope,id,input.item());
                var receipt=bookings.receipt(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
                var correction=finance.reviewBookingCancellation(scope,receipt.invoice(),test);
                if (correction.version()!=input.expectedInvoiceVersion() || !correction.amount().equals(input.reviewedAmount()))
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_APPROVAL_TARGET_CHANGED");
                UUID evidence=bookings.issueCancellationApproval(id,input.item(),correction.version(),
                    new BigDecimal(correction.amount()),input.submitterLogin());
                audit.append(scope,"SYNTHETIC_BOOKING_CANCELLATION_APPROVED","synthetic_order",id);
                return evidence;
            });
        });
    }

    public UUID pendingCancellationApproval(SessionAccess user, UUID revision, UUID id, UUID item) {
        return tx.executeFreshTotp(user,revision,"order.cancel",false,scope->{
            require(user,revision,"order.read");
            require(user,revision,"invoice.read");
            if (!tx.hasFreshTotpPermission(user,revision,item==null ? "invoice.cancel" : "invoice.correct"))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FRESH_MFA_REQUIRED");
            UUID test=cancellationTarget(scope,id,item);
            var receipt=bookings.receipt(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            var correction=finance.reviewBookingCancellation(scope,receipt.invoice(),test);
            return bookings.pendingCancellationApproval(scope,id,item,user.membershipId(),correction.version()).orElse(null);
        });
    }

    private UUID cancellationTarget(Scope scope, UUID id, UUID itemId) {
        var order=bookings.order(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (order.cancelled() || order.cancelledItem()!=null)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_CANCELLATION_ALREADY_RECORDED");
        UUID test=null;
        if (itemId!=null) {
            var item=bookings.items(scope,id).stream().filter(candidate->candidate.id().equals(itemId))
                .findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (item.group()!=null) throw invalid("BOOKING_PACKAGE_COMPONENT_CANCELLATION");
            test=item.configuration();
        }
        boolean specimenWork=bookings.anySpecimenWork(id,itemId);
        var dependencies=new OrderCancellation.Dependencies(Evidence.ABSENT,Evidence.ABSENT,
            specimenWork ? Evidence.PRESENT : Evidence.ABSENT,Evidence.ABSENT,Evidence.ABSENT,Evidence.ABSENT);
        if (OrderCancellation.review(true,true,OrderItemStatus.BOOKED,dependencies)
            !=OrderCancellation.Result.ELIGIBLE_FOR_REVIEW) throw invalid("BOOKING_SPECIMEN_DEPENDENCIES");
        return test;
    }

    public Readiness readiness(SessionAccess user, UUID revision, UUID order, UUID item) {
        return tx.execute(user,revision,"order.read",false,scope->{
            require(user,revision,"sample.read");
            return bookings.readiness(order,item).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        });
    }

    private static void verifyPage(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private String authorize(Scope scope, SessionAccess user, UUID revision, Request request) {
        String prefix=bookings.samplePrefix(scope)
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        for (String code : List.of("catalog.read","price.read","invoice.create","invoice.read")) {
            require(user,revision,code);
        }
        if (!tx.hasEnrolledMfa())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"MFA_ENROLLMENT_REQUIRED");
        if (request.selection().discount()!=null) {
            require(user,revision,"discount.read");
            require(user,revision,"discount.apply");
        }
        if (request.estimate()!=null) {
            require(user,revision,"estimate.read");
            require(user,revision,"estimate.convert");
        }
        // Recheck package authority even on replay. Current availability is validated only for a new booking.
        if (bookings.hasComposition(scope,request.selection().selections())) require(user,revision,"package.read");
        patients.verifyBookingReferences(user,revision,scope,request.patient(),request.doctor());
        return prefix;
    }

    private Review review(Scope scope, SessionAccess user, UUID revision, Request request, String prefix, boolean lock) {
        var reference=request.estimate();
        IssuedEstimate root=null;
        if (reference!=null) {
            UUID rootId=bookings.estimateRoot(scope,reference.id());
            if (!rootId.equals(reference.id())) root=requireAvailable(finance.issuedWithinBooking(scope,rootId,lock));
        }
        var issued=request.estimate()==null ? null : finance.issuedWithinBooking(scope,request.estimate().id(),lock);
        if (issued!=null && requireAvailable(issued).draftRevision()!=request.estimate().revision())
            throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_ESTIMATE_UNAVAILABLE");
        var financial=finance.quoteWithinBooking(scope,user,revision,request.selection());
        EstimateTerms estimate=null;
        if (issued!=null) {
            var original=issued.document().snapshot().path("quote");
            if (!issuedSelections(issued).equals(request.selection().selections()))
                throw invalid("BOOKING_ESTIMATE_SELECTION_MISMATCH");
            var current=json.valueToTree(financial);
            boolean changed=List.of("policy","settingsRevision","currency","lines","discount","total").stream()
                .anyMatch(field->!original.path(field).equals(current.path(field)));
            var state=root!=null && "EXPIRED".equals(root.state()) ? "EXPIRED" : issued.state();
            estimate=new EstimateTerms(issued.document().id(),issued.document().number(),state,changed || root!=null,original,
                root==null ? null : root.document().number(),root==null ? null : root.document().snapshot().path("quote"));
        }
        var options=reception.financeSelections(scope,request.selection().selections(),clock.instant());
        var byId=new HashMap<UUID,ReceptionSelection>();
        options.forEach(option->byId.put(option.configurationRevision(),option));
        var ordered=new ArrayList<ReceptionSelection>();
        var requirements=new ArrayList<Requirement>();
        for (var line:financial.lines()) {
            var option=byId.get(line.configuration());
            if (option==null || !option.price().revision().equals(line.priceRevision())
                || !option.components().stream().map(ReceptionSelection.Component::revision).toList().equals(line.components()))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_QUOTE_CHANGED");
            ordered.add(option);
            for (var component:option.components()) {
                var pins=bookings.requirements(scope,component.revision());
                if (pins.isEmpty()) throw invalid("BOOKING_SPECIMEN_REQUIREMENT_MISSING");
                requirements.addAll(pins);
            }
        }
        validateGroups(requirements);
        String digest=digest(json.writeValueAsBytes(new ReviewedTerms(request,financial.digest(),requirements,prefix,estimate)));
        return new Review(new Quote(digest,financial,List.copyOf(requirements),estimate),ordered);
    }

    private static IssuedEstimate requireAvailable(IssuedEstimate issued) {
        if (!List.of("ISSUED","EXPIRED").contains(issued.state()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"BOOKING_ESTIMATE_UNAVAILABLE");
        return issued;
    }

    private static List<UUID> issuedSelections(IssuedEstimate estimate) {
        var selections=new ArrayList<UUID>();
        for (var line:estimate.document().snapshot().path("quote").path("lines"))
            selections.add(UUID.fromString(line.path("configuration").asText()));
        return selections;
    }

    private UUID persist(Scope scope, SessionAccess user, UUID revision, Request request, Review review, String prefix) {
        UUID order=UUID.randomUUID();
        bookings.createOrder(scope,order,UUID.randomUUID(),request,review.quote().digest());
        UUID invoice=finance.issueWithinBooking(scope,user,revision,
            new InvoiceIssue(order,review.quote().financial().digest(),request.selection()));
        for (var option:review.options()) {
            UUID group=option.kind().equals("TEST") ? null : option.configurationRevision();
            for (var component:option.components()) bookings.item(scope,order,invoice,component,group);
        }
        var groups=new HashMap<UUID,UUID>();
        for (var requirement:review.quote().requirements()) {
            UUID specimen=requirement.group()==null ? null : groups.get(requirement.group());
            if (specimen==null) {
                specimen=UUID.randomUUID();
                bookings.specimen(scope,order,specimen,prefix+"-"+specimen.toString().toUpperCase(Locale.ROOT),requirement);
                if (requirement.group()!=null) groups.put(requirement.group(),specimen);
            }
            bookings.link(scope,order,specimen,requirement);
        }
        audit.append(scope,"SYNTHETIC_BOOKING_CONFIRMED","synthetic_order",order);
        return order;
    }

    private void require(SessionAccess user, UUID revision, String code) {
        if (!tx.hasPermission(user,revision,code,false)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private static void validateGroups(List<Requirement> requirements) {
        var groups=new HashMap<UUID,Requirement>();
        for (var requirement:requirements) {
            if (requirement.group()==null) continue;
            var prior=groups.putIfAbsent(requirement.group(),requirement);
            if (prior!=null && (!prior.specimen().equals(requirement.specimen())
                || !prior.container().equals(requirement.container()) || !prior.quantity().equals(requirement.quantity())
                || !prior.unit().equals(requirement.unit())))
                throw invalid("BOOKING_SPECIMEN_GROUP_INCONSISTENT");
        }
    }

    private static ResponseStatusException invalid(String reason) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,reason);
    }

    private static String digest(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private record ReviewedTerms(Request booking, String financialDigest, List<Requirement> requirements, String prefix,
                                 EstimateTerms estimate) {}
    private record Review(Quote quote, List<ReceptionSelection> options) {}
}
