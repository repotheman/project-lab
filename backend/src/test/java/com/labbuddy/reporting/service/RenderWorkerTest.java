package com.labbuddy.reporting.service;

import com.labbuddy.reporting.repository.RenderWorkerRepository;
import com.labbuddy.reporting.repository.RenderWorkerRepository.Claim;
import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.time.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RenderWorkerTest {
    private final RenderWorkerRepository db=mock(RenderWorkerRepository.class);
    private final UUID org=UUID.randomUUID(),branch=UUID.randomUUID();
    private final JsonMapper json=new JsonMapper();

    @Test void pausedClaimNeverWritesAFile(@TempDir Path root) throws IOException {
        var claim=new Claim(org,branch,UUID.randomUUID(),UUID.randomUUID());
        when(db.claim()).thenReturn(claim,null);
        new RenderWorker(db,json,root.toString()).poll();
        verify(db).step(claim,"LOAD",null,null);
        verify(db,never()).step(any(),eq("FINISH"),any(),any());
        try(var entries=Files.list(root)){assertEquals(0,entries.count());}
    }

    @Test void reconciliationQuarantinesOnlyOldAbandonedOutputs(@TempDir Path root)throws Exception{
        var worker=new RenderWorker(db,json,root.toString());
        var directory=Files.createDirectories(root.resolve(org.toString()).resolve(branch.toString()));
        for(String state:new String[]{"RELEASED","PENDING","FAILED",null}){
            UUID id=UUID.randomUUID();
            when(db.disposition(org,branch,id)).thenReturn(state);
            Path file=Files.writeString(directory.resolve(id+".pdf"),"synthetic");
            Files.setLastModifiedTime(file,FileTime.from(Instant.now().minus(Duration.ofDays(2))));
            var held=root.resolve(".quarantine").resolve(root.relativize(file));
            worker.reconcile();
            assertEquals("FAILED".equals(state),Files.exists(held));
            assertEquals("synthetic",Files.readString("FAILED".equals(state)?held:file));
        }
        Path recent=Files.writeString(directory.resolve("pending-123.part"),"in progress");
        worker.reconcile();
        assertTrue(Files.exists(recent));
    }
}
