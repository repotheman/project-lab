package com.labbuddy.organization.mapper;

import com.labbuddy.organization.dto.response.FileResponse;
import com.labbuddy.organization.entity.LogoFile;

public final class LogoMapper {
    private LogoMapper() {}

    public static FileResponse response(LogoFile file) {
        return new FileResponse(file.id(), file.mime(), file.bytes(), file.sha256());
    }
}
