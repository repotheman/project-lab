package com.labbuddy.reporting.service;

import com.labbuddy.reporting.domain.*;
import com.labbuddy.reporting.dto.Reports.*;
import com.labbuddy.reporting.repository.ReportRepository;
import com.labbuddy.shared.tenancy.*;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.audit.service.AuditService;
import java.util.*;
import java.io.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
@ConditionalOnProperty(name={"labbuddy.reporting.synthetic-enabled","labbuddy.clinical.synthetic-enabled"},havingValue="true")
public record ReportService(TenantTransactions tx,ReportRepository store,AuditService audit,
        IdempotencyService replay,JsonMapper json,@Value("${labbuddy.reporting.private-root}") String root) {
    private static ResponseStatusException error(String code){return new ResponseStatusException(HttpStatus.CONFLICT,code);}
    private void require(SessionAccess a,UUID c,String code){
        if(!tx.hasPermission(a,c,code,false)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
    private String digest(Object v){return ReportFiles.hash(json.writeValueAsBytes(v));}
    private static String text(JsonNode n,String key){return n.path(key).asText();}
    private static UUID uuid(JsonNode n,String key){return UUID.fromString(text(n,key));}
    public List<JsonNode> history(SessionAccess a,UUID c,String q,UUID order,UUID patient,int page){
        return tx.execute(a,c,"report.read",false,s->store.history(q,order,patient,page*25,
            patient==null && tx.hasFreshTotpPermission(a,c,"report.release")));
    }
    public List<JsonNode> queue(SessionAccess a,UUID c,String q,int page){
        return tx.execute(a,c,"report.release",false,s->{
            require(a,c,"report.read");
            return store.queue(q,page*25);
        });
    }
    public List<JsonNode> settings(SessionAccess a,UUID c){
        return tx.execute(a,c,"report.template.manage",false,s->store.settings());
    }
    private Layout safe(SessionAccess a,UUID c,Template t){
        var l=t.layout();
        // A reopened version contains normalized pixels, never the original upload.
        // Only reuse pixels from the exact stored revision visible in this scope.
        JsonNode saved=tx.executeFreshTotp(a,c,"report.template.manage",t.organization(),s->
            t.expected()==null?null:store.settings().stream()
                .filter(n->t.expected().equals(uuid(n,"id"))&&n.path("organization").asBoolean()==t.organization())
                .map(n->n.path("layout")).findFirst().orElse(null));
        try{
            String bg=null,logo=null;
            if(l.mode()==Mode.PDF){
                String data=Objects.requireNonNull(l.background());
                bg=saved!=null&&data.equals(saved.path("background").asText(null))?data:Artwork.raster(data,true);
            }
            if(l.mode()==Mode.DIGITAL&&l.logo()!=null)
                logo=saved!=null&&l.logo().equals(saved.path("logo").asText(null))?l.logo():Artwork.raster(l.logo(),false);
            return new Layout(l.mode(),l.heading(),l.contact(),l.footer(),l.top(),l.bottom(),l.left(),l.right(),
                l.font(),l.partial(),l.combined(),l.requirePaid(),bg,logo);
        }catch(IOException|IllegalArgumentException|NullPointerException ex){throw error("REPORT_ARTWORK_REJECTED");}
    }
    private byte[] render(Layout l,JsonNode snapshot,String number){
        try{return ReportPdf.render(l,snapshot,number);}
        catch(IOException|IllegalArgumentException ex){throw error("REPORT_RENDER_FAILED");}
    }
    public Preview sample(SessionAccess a,UUID c,Template t){
        var l=safe(a,c,t);
        if(l.mode()==Mode.INHERIT) throw error("REPORT_SELECT_TEMPLATE");
        var sample=json.readTree("""
            {"lines":[{"name":"Example Patient","number":"SYN-001","test":"Example panel","revision":1,
            "samples":[{"sampleNumber":"SYN-001"}],"parameters":[{"code":"A","label":"Example parameter"}],
            "values":{"A":{"value":"12.50","unit":"SYN","reference":"Sample band","flag":"WITHIN"}},
            "signer":{"name":"Example reviewer","time":"Synthetic example"}}]}
            """);
        return new Preview(digest(l),Base64.getEncoder().encodeToString(render(l,sample,"PREVIEW")));
    }
    public UUID save(SessionAccess a,UUID c,Template t,UUID key){
        var l=safe(a,c,t);
        if(l.mode()==Mode.INHERIT?t.organization():!digest(l).equals(t.previewDigest()))
            throw error("REPORT_PREVIEW_REQUIRED");
        return tx.executeFreshTotp(a,c,"report.template.manage",t.organization(),s->
            replay.once(s,"report-template",key,json.writeValueAsBytes(t),()->{
                store.lockSettings(s);
                var previous=store.settings().stream().filter(n->n.path("organization").asBoolean()==t.organization())
                    .map(n->uuid(n,"id")).findFirst().orElse(null);
                if(!Objects.equals(previous,t.expected()))throw error("REPORT_TEMPLATE_CHANGED");
                UUID id=store.save(s,t,l);
                audit.append(s,"SYNTHETIC_REPORT_TEMPLATE","report_template",id);
                return id;
            }));
    }
    private JsonNode snapshot(Scope s,Request request){
        store.lock(s,request.order());
        store.lockSettings(s);
        var template=store.settings().stream().filter(n->!"INHERIT".equals(text(n.path("layout"),"mode")))
            .findFirst().orElseThrow(()->error("REPORT_TEMPLATE_REQUIRED"));
        var layout=template.path("layout");
        List<JsonNode> lines=new ArrayList<>();
        Set<UUID> items=new HashSet<>();
        for(var selection:request.items()){
            if(!items.add(selection.item()))throw error("REPORT_DUPLICATE");
            var line=store.input(selection);
            if(line==null||line.isNull()||!request.order().equals(uuid(line,"order")))
                throw error("REPORT_INELIGIBLE");
            if(request.previous()==null && store.requiresAmendment(request.order(),selection))
                throw error("REPORT_AMENDMENT_REQUIRED");
            if(layout.path("requirePaid").asBoolean(true)&&!line.path("paid").asBoolean())
                throw error("REPORT_PAYMENT_REQUIRED");
            lines.add(line);
        }
        boolean partial=lines.size()<lines.getFirst().path("count").asInt();
        if((partial&&!layout.path("partial").asBoolean())||(lines.size()>1&&!layout.path("combined").asBoolean()))
            throw error("REPORT_SELECTION_BLOCKED");
        String prior=null;
        if(request.previous()!=null){
            Job old=get(request.previous());
            if(!"RELEASED".equals(old.state())||!old.order().equals(request.order())||
                request.reason()==null||request.reason().isBlank()) throw error("REPORT_AMENDMENT_REQUIRED");
            Set<UUID> before=new HashSet<>(),results=new HashSet<>();
            for(var line:old.snapshot().path("lines")){before.add(uuid(line,"item"));results.add(uuid(line,"result"));}
            if(!before.equals(items)||lines.stream().allMatch(n->results.contains(uuid(n,"result"))))
                throw error("REPORT_NEW_AUTHORIZATION_REQUIRED");
            prior="SYN-"+old.number();
        }
        var frozen=json.createObjectNode();
        frozen.put("renderer","jasper7-pdfbox3-v2");
        frozen.put("template",text(template,"id"));
        frozen.set("layout",layout);
        frozen.set("lines",json.valueToTree(lines));
        frozen.put("partial",partial);
        frozen.put("previous",Objects.toString(request.previous(),null));
        frozen.put("previousNumber",prior);
        frozen.put("reason",request.reason());
        return frozen;
    }
    private void check(SessionAccess a,UUID c,UUID prior){
        require(a,c,"report.read");
        if(prior!=null&&!tx.hasFreshTotpPermission(a,c,"report.amend"))throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
    public ClinicalPreview preview(SessionAccess a,UUID c,Request input){
        var frozen=tx.execute(a,c,"report.release",false,s->{
            check(a,c,input.previous());
            return snapshot(s,input);
        });
        byte[] pdf=render(json.treeToValue(frozen.get("layout"),Layout.class),frozen,"PREVIEW");
        try{
            var pages=ReportPdf.reviewPages(pdf);
            return tx.execute(a,c,"report.release",false,s->{
                check(a,c,input.previous());
                if(!digest(snapshot(s,input)).equals(digest(frozen)))throw error("REPORT_PREVIEW_CHANGED");
                audit.append(s,"SYNTHETIC_REPORT_PREVIEW","order",input.order());
                return new ClinicalPreview(digest(frozen),pages);
            });
        }catch(IOException ex){throw error("REPORT_PREVIEW_FAILED");}
    }
    public UUID request(SessionAccess a,UUID c,Request input,UUID key){
        return tx.executeFreshTotp(a,c,"report.release",false,s->{
            check(a,c,input.previous());
            return replay.once(s,"synthetic-report",key,json.writeValueAsBytes(input),()->{
                var frozen=snapshot(s,input);
                var hash=digest(frozen);
                if(!hash.equals(input.previewDigest()))throw error("REPORT_PREVIEW_CHANGED");
                var intent=digest(input.items().stream().map(Selection::result).sorted().toList());
                UUID id=store.create(s,input,frozen,intent,hash);
                audit.append(s,"SYNTHETIC_REPORT_REQUEST","report",id);
                return id;
            });
        });
    }
    private Job get(UUID id){
        var job=store.job(id);
        if(job==null)throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return job;
    }
    public UUID retry(SessionAccess a,UUID c,UUID failed,String reason,UUID key){
        return tx.executeFreshTotp(a,c,"report.release",false,s->{
            require(a,c,"jobs.read");
            require(a,c,"jobs.retry");
            require(a,c,"report.read");
            Job job=get(failed);
            if(!job.actor().equals(s.actor()))throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            check(a,c,job.previous());
            if(!"FAILED".equals(job.state()))throw error("FAILED_JOB_REQUIRED");
            return replay.once(s,"report-retry",key,json.writeValueAsBytes(List.of(failed,reason)),()->{
                var request=validate(a,c,s,job);
                var intent=digest(request.items().stream().map(Selection::result).sorted().toList());
                UUID next=store.create(s,request,job.snapshot(),intent,job.digest());
                store.link(s,failed,next,reason);
                audit.append(s,"SYNTHETIC_REPORT_RETRY","report",next);
                return next;
            });
        });
    }
    private Request validate(SessionAccess a,UUID c,Scope s,Job job){
        check(a,c,job.previous());
        if(!job.actor().equals(s.actor()))throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        List<Selection> items=new ArrayList<>();
        for(var line:job.snapshot().path("lines"))items.add(new Selection(uuid(line,"item"),uuid(line,"result")));
        var request=new Request(job.order(),items,job.previous(),job.snapshot().path("reason").asText(null),job.digest());
        if(!digest(snapshot(s,request)).equals(job.digest()))throw error("REPORT_PREVIEW_CHANGED");
        return request;
    }
    public String process(SessionAccess a,UUID c,UUID id){
        UUID lease=UUID.randomUUID();
        var job=tx.execute(a,c,"report.release",false,s->{
            require(a,c,"report.read");
            var j=get(id);
            if(!j.actor().equals(s.actor()))throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if(j.previous()!=null)require(a,c,"report.amend");
            if(!tx.hasFreshTotpPermission(a,c,"report.release"))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FRESH_MFA_REQUIRED");
            check(a,c,j.previous());
            if(!"PENDING".equals(j.state()))return j;
            if(j.attempts()>=3 && store.expire(id)){
                audit.append(s,"SYNTHETIC_REPORT_FAILURE","report",id);
                return get(id);
            }
            if(!store.claim(id,lease))throw error("REPORT_BUSY");
            return j;
        });
        if(!"PENDING".equals(job.state()))return job.state();
        try{
            var path=tx.executeFreshTotp(a,c,"report.release",false,s->{
                validate(a,c,s,job);
                return ReportFiles.path(root,s,id);
            });
            var layout=json.treeToValue(job.snapshot().get("layout"),Layout.class);
            byte[] bytes=render(layout,job.snapshot(),"SYN-"+job.number());
            ReportFiles.publish(path,bytes);
            return tx.executeFreshTotp(a,c,"report.release",false,s->{
                validate(a,c,s,job);
                if(!store.finish(id,lease,ReportFiles.hash(bytes),bytes.length))throw error("REPORT_LEASE_LOST");
                audit.append(s,"SYNTHETIC_REPORT_RELEASE","report",id);
                return "RELEASED";
            });
        }catch(IOException|RuntimeException failure){
            boolean paused=tx.execute(a,c,"report.release",false,s->{
                require(a,c,"report.read");
                if(job.previous()!=null)require(a,c,"report.amend");
                if(!tx.hasFreshTotpPermission(a,c,"report.release")
                        || (job.previous()!=null&&!tx.hasFreshTotpPermission(a,c,"report.amend"))){
                    if(store.pause(id,lease))audit.append(s,"SYNTHETIC_REPORT_MFA_PAUSE","report",id);
                    return true;
                }
                store.fail(id,lease,failure instanceof ResponseStatusException);
                audit.append(s,"SYNTHETIC_REPORT_FAILURE","report",id);
                return false;
            });
            if(paused)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"FRESH_MFA_REQUIRED");
            throw error("REPORT_GENERATION_FAILED");
        }
    }
    public byte[] file(SessionAccess a,UUID c,UUID id,boolean print){
        return tx.execute(a,c,print?"report.print":"report.download",false,s->{
            require(a,c,"report.read");
            Job j=get(id);
            if(!"RELEASED".equals(j.state()))throw error("REPORT_NOT_RELEASED");
            try{
                var bytes=ReportFiles.read(ReportFiles.path(root,s,id),j.sha256(),j.bytes());
                audit.append(s,print?"SYNTHETIC_REPORT_PRINT":"SYNTHETIC_REPORT_DOWNLOAD","report",id);
                return bytes;
            }catch(IOException e){throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"REPORT_UNAVAILABLE");}
        });
    }
}
