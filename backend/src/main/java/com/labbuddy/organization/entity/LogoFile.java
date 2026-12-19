package com.labbuddy.organization.entity;

import jakarta.persistence.*;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

/** Immutable metadata only. Storage keys never cross the HTTP boundary. */
@Entity
@Immutable
@Table(name = "files")
public class LogoFile {
    @Id @Column(name = "id") private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "branch_id") private UUID branchId;
    @Column(name = "created_by", nullable = false) private UUID createdBy;
    @Column(name = "purpose", nullable = false) private String purpose;
    @Column(name = "storage_key", nullable = false) private String storageKey;
    @Column(name = "storage_version", nullable = false) private String storageVersion;
    @Column(name = "mime", nullable = false) private String mime;
    @Column(name = "bytes", nullable = false) private long bytes;
    @Column(name = "sha256", nullable = false) private String sha256;

    protected LogoFile() {}

    public LogoFile(UUID id, UUID organizationId, UUID branchId, UUID actor, long bytes, String digest) {
        this.id = id;
        this.organizationId = organizationId;
        this.branchId = branchId;
        this.createdBy = actor;
        this.purpose = "LOGO";
        this.storageKey = organizationId + "/" + id + ".png";
        this.storageVersion = id.toString();
        this.mime = "image/png";
        this.bytes = bytes;
        this.sha256 = digest;
    }

    public UUID id() { return id; }
    public String mime() { return mime; }
    public long bytes() { return bytes; }
    public String sha256() { return sha256; }
}
