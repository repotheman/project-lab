package com.labbuddy.organization.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.organization.dto.response.FileResponse;
import com.labbuddy.organization.entity.LogoFile;
import com.labbuddy.organization.mapper.LogoMapper;
import com.labbuddy.organization.repository.AdministrationRepository;
import com.labbuddy.organization.repository.LogoRepository;
import com.labbuddy.organization.repository.LogoWriter;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.storage.service.PrivateLogos;
import java.util.UUID;
import java.nio.charset.StandardCharsets;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public record LogoService(TenantTransactions transactions, LogoRepository logos, LogoWriter writer,
                          AdministrationRepository admin, PrivateLogos storage, IdempotencyService replay,
                          AuditService audit) {
    public FileResponse upload(SessionAccess actor, UUID revision, UUID key, MultipartFile file, boolean shared) {
        return transactions.execute(actor,revision,"template.manage",false,scope->upload(scope,key,file,shared));
    }

    public byte[] preview(SessionAccess actor, UUID revision, UUID id) {
        return transactions.execute(actor,revision,"template.manage",false,scope->preview(scope,id));
    }

    private FileResponse upload(Scope scope, UUID key, MultipartFile file, boolean shared) {
        if (shared) admin.require("template.manage",true);
        var image=storage.sanitize(file);
        UUID id=replay.once(scope,"POST /files",key,(shared+":LOGO:"+image.digest()).getBytes(StandardCharsets.UTF_8),()->{
            UUID created=UUID.randomUUID();
            storage.create(scope.organization(),created,image);
            writer.insert(new LogoFile(created,scope.organization(),shared ? null : scope.branch(),
                scope.actor(),image.bytes().length,image.digest()));
            audit.append(scope,"LOGO_UPLOADED","file",created);
            return created;
        });
        return metadata(scope,id);
    }

    private FileResponse metadata(Scope scope, UUID id) {
        return logos.findByIdAndOrganizationIdAndPurpose(id,scope.organization(),"LOGO")
            .map(LogoMapper::response)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private byte[] preview(Scope scope,UUID id) {
        var content=storage.read(scope.organization(),id,metadata(scope,id).sha256());
        audit.append(scope,"LOGO_PREVIEWED","file",id);
        return content;
    }
}
