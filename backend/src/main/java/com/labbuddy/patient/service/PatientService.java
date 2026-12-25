package com.labbuddy.patient.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.patient.dto.request.*;
import com.labbuddy.patient.dto.request.PatientRequest.*;
import com.labbuddy.patient.dto.response.PatientResponse;
import com.labbuddy.patient.dto.response.PatientResponse.*;
import com.labbuddy.patient.exception.DuplicateReview;
import com.labbuddy.patient.repository.PatientRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;
import static com.labbuddy.patient.domain.PatientRules.*;
import static org.springframework.http.HttpStatus.*;

@Service
public class PatientService {
    private final TenantTransactions tx;
    private final PatientRepository db;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;

    PatientService(TenantTransactions tx, PatientRepository db, IdempotencyService replay, AuditService audit, JsonMapper json) {
        this.tx=tx;
        this.db=db;
        this.replay=replay;
        this.audit=audit;
        this.json=json;
    }

    public Page<Summary> search(SessionAccess user,UUID rev,SearchRequest q) {
        return tx.execute(user,rev,"patient.read",false,s->{
            String mobile=normalize(new Contact(Kind.MOBILE,q.mobile()));
            if ((!clean(q.mobile()).isEmpty() && !mobile.matches("[0-9]{5,15}")) ||
                (mobile.isEmpty() && clean(q.name()).isEmpty() && clean(q.patientNo()).isEmpty()))
                throw new ResponseStatusException(UNPROCESSABLE_CONTENT);
            return db.search(s.organization(),q,mobile,Objects.requireNonNullElse(q.page(),0),Objects.requireNonNullElse(q.size(),25));
        });
    }

    public PatientResponse profile(SessionAccess user,UUID rev,UUID id,boolean receptionSelection) {
        return tx.execute(user,rev,"patient.read",false,s->{
            var patient=db.find(s.organization(),id,!receptionSelection && db.allowed(user.ticket(),rev,"patient.notes"))
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND));
            if (!receptionSelection) return patient;
            return new PatientResponse(patient.id(),patient.patientNo(),patient.version(),patient.fullName(),
                patient.birthDate(),patient.age(),null,List.of(),null,null);
        });
    }

    @org.springframework.transaction.annotation.Transactional(
        propagation=org.springframework.transaction.annotation.Propagation.MANDATORY)
    public void verifyBookingReferences(SessionAccess user, UUID revision, TenantTransactions.Scope scope,
                                        UUID patient, UUID doctor) {
        if (!tx.hasPermission(user,revision,"patient.read",false))
            throw new ResponseStatusException(FORBIDDEN);
        if (db.find(scope.organization(),patient,false).isEmpty() ||
            (doctor!=null && db.doctors(scope.organization(),doctor,null,0,1).items().isEmpty()))
            throw new ResponseStatusException(NOT_FOUND);
    }

    private String allocate(UUID org,PatientRepository.Config config) {
        String period=switch (Objects.toString(config.period(),"")) {
            case "YEARLY" -> config.today().format(DateTimeFormatter.ofPattern("uuuu",Locale.ROOT));
            case "MONTHLY" -> config.today().format(DateTimeFormatter.ofPattern("uuuuMM",Locale.ROOT));
            default -> "";
        };
        return Objects.requireNonNullElse(config.prefix(),"PAT")+"-"+(period.isEmpty()?"":period+"-")+
            String.format(Locale.ROOT,"%06d",db.next(org,period));
    }

    public PatientResponse save(SessionAccess user,UUID rev,UUID key,UUID target,PatientRequest p) {
        boolean create=target==null;
        return tx.execute(user,rev,create?"patient.create":"patient.update",false,s->{
            UUID org=s.organization();
            boolean read=db.allowed(user.ticket(),rev,"patient.read");
            boolean notes=read && db.allowed(user.ticket(),rev,"patient.notes");
            if ((!read && !create) || (!notes && p.restrictedNotes()!=null)) throw new ResponseStatusException(FORBIDDEN);
            UUID receipt=replay.once(s,create?"POST /patients":"PATCH /patients/"+target,key,json.writeValueAsBytes(p),()->{
                var config=db.lockDirectory(org);
                if (create!=(p.expectedVersion()==null) || !valid(p,config.today(),config.required()) ||
                    (p.doctorId()!=null && db.doctors(org,p.doctorId(),null,0,1).items().isEmpty()))
                    throw new ResponseStatusException(UNPROCESSABLE_CONTENT);
                UUID id=create?UUID.randomUUID():target;
                if (!create && db.find(org,id,false).isEmpty()) throw new ResponseStatusException(NOT_FOUND);
                if (!db.save(s,id,create?allocate(org,config):null,p,notes)) throw new ResponseStatusException(CONFLICT);
                var matches=db.matches(org,id);
                if (!matches.isEmpty()) {
                    UUID challenge=UUID.nameUUIDFromBytes(json.writeValueAsBytes(Arrays.asList(s.actor(),org,target,
                        p.fullName(),p.birthDate(),p.age(),p.contacts(),matches)));
                    if (!read || !challenge.equals(p.review()) || clean(p.duplicateReason()).isEmpty())
                        throw new DuplicateReview(read?challenge:null);
                }
                audit.append(s,create?"PATIENT_REGISTERED":"PATIENT_UPDATED","patient",id);
                if (!matches.isEmpty()) audit.append(s,"PATIENT_DUPLICATE_REVIEWED","patient",id);
                return db.snapshot(s,id,matches.isEmpty()?null:p.duplicateReason());
            });
            var result=db.receipt(org,receipt,notes);
            return read?result:new PatientResponse(result.id(),result.patientNo(),result.version(),null,null,null,null,List.of(),null,null);
        });
    }

    public Page<Doctor> doctors(SessionAccess user,UUID rev,String name,int page,int size) {
        if (page<0 || size<1 || size>100 || clean(name).length()>160) throw new ResponseStatusException(BAD_REQUEST);
        return tx.execute(user,rev,"patient.read",false,s->db.doctors(s.organization(),null,name,page,size));
    }

    public Doctor registerDoctor(SessionAccess user,UUID rev,UUID key,DoctorRequest p) {
        return tx.execute(user,rev,"doctor.manage",false,s->{
            if (p.contact()!=null && p.contact().phone()!=null &&
                !normalize(new Contact(Kind.MOBILE,p.contact().phone())).matches("[0-9]{5,15}"))
                throw new ResponseStatusException(UNPROCESSABLE_CONTENT);
            UUID id=replay.once(s,"POST /doctors",key,json.writeValueAsBytes(p),()->{
                UUID added=db.addDoctor(s,p);
                audit.append(s,"DOCTOR_REGISTERED","doctor",added);
                return added;
            });
            return db.doctors(s.organization(),id,null,0,1).items().getFirst();
        });
    }
}
