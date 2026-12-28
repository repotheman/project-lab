package com.labbuddy.billing.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.billing.domain.FinancialAmounts;
import com.labbuddy.billing.dto.FinancialModels.*;
import com.labbuddy.billing.repository.FinancialRepository;
import com.labbuddy.billing.repository.FinancialRepository.Policy;
import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.service.EstimateDraftService;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
@ConditionalOnProperty(name="labbuddy.billing.synthetic-enabled",havingValue="true")
public record FinancialService(TenantTransactions tx, FinancialRepository repository, FinancialQuoteService quotation,
                               EstimateDraftService reception, AuditService audit, IdempotencyService replay,
                               Clock clock, JsonMapper json) {
    public boolean estimateIssuanceAvailable(SessionAccess user, UUID rev) {
        return tx.execute(user,rev,"estimate.read",false,scope->repository.policy(scope,null).isPresent());
    }
    public Quote quote(SessionAccess user, UUID rev, Selection request) {
        return tx.execute(user,rev,"price.read",false,
            scope->quoteWithinBooking(scope,user,rev,request));
    }

    public Quote quoteWithinBooking(Scope scope, SessionAccess user, UUID rev, Selection request) {
        return quotation.calculate(user,rev,scope,policy(scope,null),request);
    }

    public Quote estimateQuote(SessionAccess user, UUID rev, UUID estimate, Discount discount) {
        return tx.execute(user,rev,"estimate.read",false,scope->{
            var head=reception.financeDraft(scope,estimate,false);
            if (!"DRAFT".equals(head.state()) || repository.issuedEstimate(scope,estimate).isPresent())
                throw conflict("FINANCE_ESTIMATE_UNAVAILABLE");
            return quotation.calculate(user,rev,scope,policy(scope,null),selection(head,discount));
        });
    }

    public IssuedEstimate issueEstimate(SessionAccess user, UUID rev, UUID estimate, UUID key, Issue input) {
        return tx.execute(user,rev,"estimate.create",false,scope->{
            require(user,rev,"estimate.read");
            requireQuotePermissions(user,rev,input.discount());
            UUID issued=once(scope,"issue/estimate/"+estimate,key,input,()->{
                var draft=reception.financeDraft(scope,estimate,true);
                if (draft.revision()!=input.expectedRevision() || !"DRAFT".equals(draft.state())
                    || repository.issuedEstimate(scope,estimate).isPresent()) throw conflict("FINANCE_ESTIMATE_CHANGED");
                var policy=policy(scope,null);
                var quote=quotation.calculate(user,rev,scope,policy,selection(draft,input.discount()));
                confirm(input.digest(),quote);
                var snapshot=quoteSnapshot(quote);
                snapshot.put("estimate",estimate);
                snapshot.put("draftRevision",draft.revision());
                var issuedAt=clock.instant();
                var expires=issuedAt.plus(Duration.ofMinutes(policy.validity()));
                snapshot.put("expiresAt",expires.toString());
                var document=write(scope,policy,"ESTIMATE",new BigDecimal(quote.total()),issuedAt,snapshot);
                repository.lines(scope,document,quote.lines());
                repository.issueEstimate(scope,document.id(),policy.currency(),estimate,draft.revision(),expires);
                return document.id();
            });
            var result=issued(scope,estimate);
            if (!result.document().id().equals(issued)) throw conflict("FINANCE_ESTIMATE_CHANGED");
            return result;
        });
    }

    public IssuedEstimate issued(SessionAccess user, UUID rev, UUID estimate) {
        return tx.execute(user,rev,"estimate.read",false,scope->issued(scope,estimate));
    }

    public IssuedEstimate issuedWithinBooking(Scope scope, UUID estimate, boolean lock) {
        return issued(scope,estimate,lock);
    }

    private IssuedEstimate issued(Scope scope, UUID estimate) {
        return issued(scope,estimate,false);
    }

    private IssuedEstimate issued(Scope scope, UUID estimate, boolean lock) {
        var draft=reception.financeDraft(scope,estimate,lock);
        var entry=repository.issuedEstimate(scope,estimate).orElseThrow(FinancialService::missing);
        var state=draft.state();
        if (repository.convertedEstimate(scope,estimate)) state="CONVERTED";
        else if (!"CANCELLED".equals(state)) state=clock.instant().isBefore(entry.expiresAt()) ? "ISSUED" : "EXPIRED";
        return new IssuedEstimate(document(scope,entry.id()),estimate,entry.revision(),entry.expiresAt(),state);
    }

    public Invoice issueInvoice(SessionAccess user, UUID rev, UUID key, InvoiceIssue input) {
        return tx.execute(user,rev,"invoice.create",false,scope->{
            require(user,rev,"invoice.read");
            enrolled();
            requireQuotePermissions(user,rev,input.selection().discount());
            UUID id=once(scope,"issue/invoice",key,input,()->issueWithinBooking(scope,user,rev,input));
            return invoice(scope,id);
        });
    }

    public List<SyntheticOrder> availableOrders(SessionAccess user, UUID rev) {
        return tx.execute(user,rev,"invoice.create",false,scope->{
            require(user,rev,"invoice.read");
            enrolled();
            return repository.availableOrders(scope);
        });
    }

    public List<String> paymentMethods(SessionAccess user, UUID rev) {
        return tx.execute(user,rev,"payment.collect",false,scope->{
            require(user,rev,"invoice.read");
            enrolled();
            return policy(scope,null).methods();
        });
    }

    /** Joins the scoped transaction using an operator fixture or a just-created synthetic booking identity. */
    public UUID issueWithinBooking(Scope scope, SessionAccess user, UUID rev, InvoiceIssue input) {
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Invoice issuance requires the caller's scoped transaction");
        require(user,rev,"invoice.create");
        require(user,rev,"invoice.read");
        enrolled();
        repository.lock(scope,input.syntheticOrder());
        var label=repository.order(scope,input.syntheticOrder()).orElseThrow(FinancialService::missing);
        if (repository.invoiced(scope,input.syntheticOrder())) throw conflict("FINANCE_ORDER_ALREADY_INVOICED");
        var policy=policy(scope,null);
        var quote=quotation.calculate(user,rev,scope,policy,input.selection());
        confirm(input.digest(),quote);
        var snapshot=quoteSnapshot(quote);
        snapshot.put("order",input.syntheticOrder());
        snapshot.put("billingLabel",label);
        var doc=write(scope,policy,"INVOICE",new BigDecimal(quote.total()),clock.instant(),snapshot);
        repository.lines(scope,doc,quote.lines());
        repository.invoice(scope,doc.id(),policy.currency(),input.syntheticOrder());
        return doc.id();
    }

    public List<Document> invoices(SessionAccess user, UUID rev, String number, int page) {
        validatePage(page);
        if (number.length()>100) throw invalid("FINANCE_INVALID_FILTER");
        return tx.execute(user,rev,"invoice.read",false,scope->repository.invoices(scope,number,page));
    }

    public Invoice invoice(SessionAccess user, UUID rev, UUID id) {
        return tx.execute(user,rev,"invoice.read",false,scope->invoice(scope,id));
    }

    public List<Event> events(SessionAccess user, UUID rev, UUID id, int page) {
        validatePage(page);
        return tx.execute(user,rev,"invoice.read",false,scope->{
            version(scope,id);
            return repository.events(scope,id,page);
        });
    }

    public List<Event> collect(SessionAccess user, UUID rev, UUID invoice, UUID key, Settlement input) {
        return tx.execute(user,rev,"payment.collect",false,scope->{
            require(user,rev,"invoice.read");
            enrolled();
            var command=once(scope,"collect/"+invoice,key,input,()->{
                var current=lockInvoice(scope,invoice,input.expectedVersion());
                var policy=policy(scope,null);
                if (!policy.currency().equals(current.document().currency())) throw invalid("FINANCE_CURRENCY_CHANGED");
                var tenderIds=new HashSet<UUID>();
                var total=BigDecimal.ZERO;
                for (var tender:input.tenders()) {
                    if (!tenderIds.add(tender.tenderId()) || !policy.methods().contains(tender.method()))
                        throw invalid("FINANCE_TENDER_INVALID");
                    if (tender.reference()!=null && !tender.reference().matches("[A-Za-z0-9_-]{1,40}"))
                        throw invalid("FINANCE_TENDER_REFERENCE_INVALID");
                    total=total.add(positive(tender.amount(),policy));
                }
                if (total.compareTo(new BigDecimal(current.balance().due()))>0) throw invalid("FINANCE_OVERPAYMENT");
                var now=clock.instant();
                var operation=UUID.randomUUID();
                for (var tender:input.tenders()) {
                    var amount=positive(tender.amount(),policy);
                    var doc=write(scope,policy,"RECEIPT",amount,now,
                        Map.of("invoice",invoice,"invoiceNumber",current.document().number(),"method",tender.method(),
                            "allocation",amount.toPlainString(),"tender",tender.tenderId()));
                    repository.post(scope,invoice,operation,policy.currency(),new Event(doc.id(),"RECEIPT",amount,
                        null,tender.method(),tender.reference(),null,null,null),tender.tenderId());
                }
                advance(scope,invoice,input.expectedVersion());
                return operation;
            });
            return repository.command(scope,command);
        });
    }

    public Event refund(SessionAccess user, UUID rev, UUID invoice, UUID payment, UUID key, Correction input) {
        return tx.executeFreshTotp(user,rev,"refund.approve",false,scope->{
            require(user,rev,"invoice.read");
            var previous=replay.previousOperation(scope,"synthetic-billing/refund/",key);
            if (previous.isPresent()) {
                String legacyOperation="refund/"+invoice;
                if (!previous.get().equals("synthetic-billing/"+legacyOperation))
                    throw conflict("FINANCE_REFUND_TARGET_CHANGED");
                UUID legacy=once(scope,legacyOperation,key,input,()->{
                    throw conflict("FINANCE_REFUND_TARGET_CHANGED");
                });
                return refundResult(scope,legacy,payment);
            }
            var targetIdentity=new RefundRequestIdentity(invoice,payment,input);
            UUID posted=once(scope,"refund",key,targetIdentity,()->{
                var target=lockInvoice(scope,invoice,input.expectedVersion());
                var policy=policy(scope,target.document().policy());
                var source=repository.payment(scope,invoice,payment).orElseThrow(FinancialService::missing);
                var amount=positive(input.amount(),policy);
                if (amount.compareTo(source.amount().subtract(repository.refunded(scope,invoice,payment)))>0)
                    throw invalid("FINANCE_REFUND_LIMIT");
                return postCorrection(scope,target,policy,"REFUND",amount,input.reason(),input.approval(),payment,
                    null,source.method());
            });
            return refundResult(scope,posted,payment);
        });
    }

    private record RefundRequestIdentity(UUID invoice, UUID payment, Correction request) {}

    private Event refundResult(Scope scope, UUID command, UUID payment) {
        return repository.command(scope,command).stream()
            .filter(event->"REFUND".equals(event.kind()) && payment.equals(event.payment()))
            .findFirst().orElseThrow(()->conflict("FINANCE_REFUND_TARGET_CHANGED"));
    }

    public Event adjust(SessionAccess user, UUID rev, UUID invoice, UUID key, Adjustment input) {
        return tx.executeFreshTotp(user,rev,"invoice.correct",false,scope->{
            require(user,rev,"invoice.read");
            return correction(scope,invoice,"adjust",key,input,()->{
                var target=lockInvoice(scope,invoice,input.expectedVersion());
                var policy=policy(scope,target.document().policy());
                var lines=target.document().snapshot().path("quote").path("lines");
                if (input.line()>lines.size()) throw invalid("FINANCE_LINE_UNAVAILABLE");
                var delta=decimal(input.amount(),policy);
                var lineTotal=new BigDecimal(lines.get(input.line()-1).path("total").asText());
                if (delta.signum()==0 || lineTotal.add(repository.lineAdjustments(scope,invoice,input.line()))
                    .add(delta).signum()<0 || new BigDecimal(target.balance().due()).add(delta).signum()<0)
                    throw invalid("FINANCE_ADJUSTMENT_LIMIT");
                return postCorrection(scope,target,policy,"ADJUSTMENT",delta,input.reason(),input.approval(),null,input.line(),null);
            });
        });
    }

    public Event cancel(SessionAccess user, UUID rev, UUID invoice, UUID key, Cancellation input) {
        return tx.executeFreshTotp(user,rev,"invoice.cancel",false,scope->{
            require(user,rev,"invoice.read");
            if (repository.belongsToBooking(invoice)) throw conflict("BOOKING_CANCELLATION_REQUIRES_COORDINATION");
            return correction(scope,invoice,"cancel",key,input,()->{
                var target=lockInvoice(scope,invoice,input.expectedVersion());
                var policy=policy(scope,target.document().policy());
                if (new BigDecimal(target.balance().net()).signum()!=0) throw invalid("FINANCE_UNRESOLVED_SETTLEMENT");
                return postCorrection(scope,target,policy,"CANCELLATION",new BigDecimal(target.balance().billed()).negate(),
                    input.reason(),input.approval(),null,null,null);
            });
        });
    }

    public void cancelWithinBooking(Scope scope, SessionAccess user, UUID rev, UUID invoice, UUID test,
                                    long expectedVersion, String reason, UUID approval, Runnable recordCancellation) {
        require(user,rev,"invoice.read");
        String permission=test==null ? "invoice.cancel" : "invoice.correct";
        if (!tx.hasFreshTotpPermission(user,rev,permission))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FRESH_MFA_REQUIRED");
        var target=lockInvoice(scope,invoice,expectedVersion);
        var correction=bookingCorrection(target,test);
        postCorrection(scope,target,policy(scope,target.document().policy()),correction.kind(),
            new BigDecimal(correction.amount()),reason,approval,null,correction.line(),null,recordCancellation);
    }

    public BookingCorrection reviewBookingCancellation(Scope scope, UUID invoice, UUID test) {
        return bookingCorrection(invoice(scope,invoice),test);
    }

    public record BookingCorrection(long version, String kind, Integer line, String currency,
                                    String amount, String outstandingAfter) {}

    private BookingCorrection bookingCorrection(Invoice target, UUID test) {
        if (target.version()!=1 || target.cancelled()) throw conflict("BOOKING_FINANCIAL_DEPENDENCIES");
        var balance=target.balance();
        var billed=new BigDecimal(balance.billed());
        if (test==null)
            return new BookingCorrection(target.version(),"CANCELLATION",null,target.document().currency(),
                billed.negate().toPlainString(),billed.subtract(billed).toPlainString());
        var lines=target.document().snapshot().path("quote").path("lines");
        for (int index=0;index<lines.size();index++) {
            var line=lines.get(index);
            if ("TEST".equals(line.path("kind").asText()) && test.toString().equals(line.path("configuration").asText())) {
                var amount=new BigDecimal(line.path("total").asText());
                if (amount.signum()==0) throw invalid("BOOKING_ZERO_CHARGE_CANCELLATION");
                return new BookingCorrection(target.version(),"ADJUSTMENT",index+1,target.document().currency(),
                    amount.negate().toPlainString(),billed.subtract(amount).toPlainString());
            }
        }
        throw conflict("BOOKING_CANCELLATION_LINE_UNAVAILABLE");
    }

    private Event correction(Scope scope, UUID invoice, String action, UUID key, Object input, Supplier<UUID> command) {
        UUID id=once(scope,action+"/"+invoice,key,input,command);
        return repository.command(scope,id).getFirst();
    }

    private UUID postCorrection(Scope scope, Invoice invoice, Policy policy, String kind, BigDecimal amount,
                                String reason, UUID approval, UUID payment, Integer line, String method) {
        return postCorrection(scope,invoice,policy,kind,amount,reason,approval,payment,line,method,()->{});
    }

    private UUID postCorrection(Scope scope, Invoice invoice, Policy policy, String kind, BigDecimal amount,
                                String reason, UUID approval, UUID payment, Integer line, String method,
                                Runnable recordCancellation) {
        if (!repository.approved(scope,approval,invoice.document().id(),kind,invoice.version(),amount,payment,line))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FINANCE_APPROVAL_REQUIRED");
        recordCancellation.run();
        var snapshot=new LinkedHashMap<String,Object>();
        snapshot.put("invoice",invoice.document().id());
        snapshot.put("invoiceNumber",invoice.document().number());
        snapshot.put("reason",reason.strip());
        snapshot.put("approval",approval);
        if (payment!=null) snapshot.put("payment",payment);
        if (line!=null) snapshot.put("line",line);
        var document=write(scope,policy,kind,amount,clock.instant(),snapshot);
        repository.post(scope,invoice.document().id(),document.id(),policy.currency(),
            new Event(document.id(),kind,amount,payment,method,null,line,reason.strip(),approval),null);
        advance(scope,invoice.document().id(),invoice.version());
        return document.id();
    }

    public Document printable(SessionAccess user, UUID rev, UUID id, boolean estimate) {
        return tx.execute(user,rev,estimate ? "estimate.read" : "invoice.read",false,scope->{
            var doc=document(scope,id);
            if (estimate!=doc.kind().equals("ESTIMATE")) throw missing();
            return doc;
        });
    }

    public Optional<byte[]> archived(SessionAccess user, UUID rev, UUID id, boolean estimate) {
        return tx.execute(user,rev,estimate ? "estimate.read" : "invoice.read",false,scope->repository.file(scope,id));
    }

    public byte[] deliver(SessionAccess user, UUID rev, UUID id, boolean estimate, byte[] rendered) {
        return tx.execute(user,rev,estimate ? "estimate.read" : "invoice.read",false,scope->{
            var doc=document(scope,id);
            if (estimate!=doc.kind().equals("ESTIMATE")) throw missing();
            if (rendered!=null) repository.archive(scope,id,rendered);
            var bytes=repository.file(scope,id).orElseThrow(FinancialService::missing);
            audit.append(scope,"SYNTHETIC_FINANCE_PRINT","financial_document",id);
            return bytes;
        });
    }

    public List<CollectionRow> collections(SessionAccess user, UUID rev, LocalDate from, LocalDate through,
                                           UUID employee, String method, String currency) {
        if (through.isBefore(from) || through.isAfter(from.plusDays(366)) || method.length()>32 || currency.length()>3)
            throw invalid("FINANCE_INVALID_FILTER");
        return tx.execute(user,rev,"collections.read",false,scope->{
            var branch=byCurrency(repository.period(scope,from,through,null,"",currency));
            if (employee==null && method.isEmpty()) return branch.values().stream().toList();
            var filtered=byCurrency(repository.period(scope,from,through,employee,method,currency));
            return branch.values().stream().map(balance->{
                var flows=filtered.getOrDefault(balance.currency(),summarize(balance.currency(),List.of()));
                return new CollectionRow(balance.currency(),flows.originalBilled(),flows.discounts(),flows.adjustments(),
                    flows.collected(),flows.refunded(),flows.net(),balance.opening(),balance.outstanding(),
                    flows.cancellations(),flows.netByMethod(),"BRANCH_UNFILTERED");
            }).toList();
        });
    }

    private static Map<String,CollectionRow> byCurrency(List<FinancialRepository.PeriodAmount> rows) {
        var groups=new TreeMap<String,List<FinancialRepository.PeriodAmount>>();
        for (var row:rows) groups.computeIfAbsent(row.currency(),ignored->new ArrayList<>()).add(row);
        var result=new LinkedHashMap<String,CollectionRow>();
        groups.forEach((currency,amounts)->result.put(currency,summarize(currency,amounts)));
        return result;
    }

    private static CollectionRow summarize(String currency, List<FinancialRepository.PeriodAmount> rows) {
        var billed=BigDecimal.ZERO;
        var discounts=BigDecimal.ZERO;
        var adjusted=BigDecimal.ZERO;
        var paid=BigDecimal.ZERO;
        var refunded=BigDecimal.ZERO;
        var opening=BigDecimal.ZERO;
        long cancellations=0;
        var tender=new TreeMap<String,BigDecimal>();
        for (var row:rows) {
            var amount=row.amount();
            if (row.opening()) {
                opening=opening.add("RECEIPT".equals(row.kind()) ? amount.negate() : amount);
                continue;
            }
            switch (row.kind()) {
                case "INVOICE" -> { billed=billed.add(amount); discounts=discounts.add(row.discount()); }
                case "ADJUSTMENT" -> adjusted=adjusted.add(amount);
                case "CANCELLATION" -> { adjusted=adjusted.add(amount); cancellations+=row.count(); }
                case "RECEIPT" -> { paid=paid.add(amount); tender.merge(row.method(),amount,BigDecimal::add); }
                case "REFUND" -> { refunded=refunded.add(amount); tender.merge(row.method(),amount.negate(),BigDecimal::add); }
                default -> throw new IllegalStateException("Unexpected ledger entry");
            }
        }
        var net=paid.subtract(refunded);
        var byMethod=new TreeMap<String,String>();
        tender.forEach((method,amount)->byMethod.put(method,amount.toPlainString()));
        return new CollectionRow(currency,billed.toPlainString(),discounts.toPlainString(),adjusted.toPlainString(),
            paid.toPlainString(),refunded.toPlainString(),net.toPlainString(),opening.toPlainString(),
            opening.add(billed).add(adjusted).subtract(net).toPlainString(),cancellations,byMethod,"BRANCH");
    }

    private Invoice lockInvoice(Scope scope, UUID id, long expected) {
        repository.lock(scope,id);
        var invoice=invoice(scope,id);
        if (invoice.version()!=expected) throw conflict("FINANCE_INVOICE_CHANGED");
        if (invoice.cancelled()) throw conflict("FINANCE_INVOICE_CANCELLED");
        return invoice;
    }

    private Invoice invoice(Scope scope, UUID id) {
        long version=version(scope,id);
        var doc=document(scope,id);
        var totals=repository.totals(scope,id);
        var b=FinancialAmounts.balance(doc.amount(),totals.adjusted(),totals.paid(),totals.refunded());
        return new Invoice(doc,version,totals.cancelled(),new Balance(b.original().toPlainString(),b.adjustment().toPlainString(),
            b.billed().toPlainString(),b.paid().toPlainString(),b.refunded().toPlainString(),b.net().toPlainString(),
            b.due().toPlainString(),b.state()));
    }

    private long version(Scope scope, UUID id) {
        return repository.version(scope,id).orElseThrow(FinancialService::missing);
    }

    private Document document(Scope scope, UUID id) {
        return repository.document(scope,id).orElseThrow(FinancialService::missing);
    }

    private Document write(Scope scope, Policy policy, String kind, BigDecimal amount, Instant now,
                           Map<String,Object> evidence) {
        var day=now.atZone(ZoneId.of(policy.zone())).toLocalDate();
        var period=policy.yearly() ? Integer.toString(day.getYear()) : "ALL";
        long sequence=repository.nextNumber(scope,kind,period);
        var number=policy.prefix()+"-"+kind+"-"+period+"-"+String.format(Locale.ROOT,"%0"+policy.width()+"d",sequence);
        var data=new LinkedHashMap<>(evidence);
        data.put("laboratory",policy.laboratory());
        data.put("branch",policy.branch());
        data.put("terms",policy.terms());
        data.put("templateVersion","synthetic-financial-v1");
        var doc=new Document(UUID.randomUUID(),kind,number,policy.currency(),amount,now,day,policy.zone(),scope.actor(),
            policy.id(),json.valueToTree(data));
        repository.document(scope,doc);
        audit.append(scope,"BRANCH","SYNTHETIC_FINANCE_"+kind,"financial_document",doc.id(),
            json.writeValueAsString(Map.of("number",number,"currency",policy.currency(),"amount",amount.toPlainString(),
                "references",evidence.keySet().stream().filter(key->Set.of("invoice","estimate","order","approval","payment","reason","line")
                    .contains(key)).collect(java.util.stream.Collectors.toMap(key->key,evidence::get)))));
        return doc;
    }

    private Map<String,Object> quoteSnapshot(Quote quote) {
        var result=new LinkedHashMap<String,Object>();
        result.put("quote",quote);
        result.put("discountTotal",quote.lines().stream().map(Line::discount).map(BigDecimal::new)
            .reduce(BigDecimal.ZERO,BigDecimal::add).toPlainString());
        return result;
    }

    private static Selection selection(EstimateResponse draft, Discount discount) {
        return new Selection(draft.items().stream()
            .map(item->item.compositionRevision()==null ? item.configurationRevision() : item.compositionRevision())
            .distinct().toList(),discount);
    }

    private UUID once(Scope scope, String operation, UUID key, Object input, Supplier<UUID> work) {
        try {
            return replay.once(scope,"synthetic-billing/"+operation,key,json.writeValueAsBytes(input),work);
        } catch (DuplicateKeyException duplicate) {
            throw conflict("FINANCE_DUPLICATE_POSTING");
        }
    }

    private Policy policy(Scope scope, UUID id) {
        return repository.policy(scope,id).orElseThrow(()->invalid("FINANCE_SYNTHETIC_POLICY_REQUIRED"));
    }

    private static void confirm(String digest, Quote quote) {
        if (!quote.digest().equals(digest)) throw conflict("FINANCE_QUOTE_CHANGED");
    }

    private void requireQuotePermissions(SessionAccess user, UUID rev, Discount discount) {
        require(user,rev,"price.read");
        require(user,rev,"catalog.read");
        if (discount!=null) require(user,rev,"discount.apply");
    }

    private void require(SessionAccess user, UUID rev, String code) {
        if (!tx.hasPermission(user,rev,code,false)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void enrolled() {
        if (!tx.hasEnrolledMfa()) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"MFA_ENROLLMENT_REQUIRED");
    }

    private void advance(Scope scope, UUID invoice, long expected) {
        if (!repository.advance(scope,invoice,expected)) throw conflict("FINANCE_INVOICE_CHANGED");
    }

    private static BigDecimal positive(String amount, Policy policy) {
        var value=decimal(amount,policy);
        if (value.signum()<=0) throw invalid("FINANCE_POSITIVE_AMOUNT_REQUIRED");
        return value;
    }

    private static BigDecimal decimal(String amount, Policy policy) {
        try { return FinancialAmounts.parse(amount,policy.scale()); }
        catch (IllegalArgumentException invalid) { throw invalid("FINANCE_AMOUNT_INVALID"); }
    }

    private static void validatePage(int page) {
        if (page<0 || page>10000) throw invalid("FINANCE_INVALID_FILTER");
    }

    private static ResponseStatusException conflict(String code) {
        return new ResponseStatusException(HttpStatus.CONFLICT,code);
    }

    private static ResponseStatusException invalid(String code) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,code);
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
}
