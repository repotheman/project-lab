package com.labbuddy.reporting.service;

import com.labbuddy.reporting.domain.ReportPdf;
import com.labbuddy.reporting.dto.Reports.Layout;
import com.labbuddy.reporting.repository.RenderWorkerRepository;
import java.io.IOException;
import java.nio.file.*;
import java.time.*;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

@Service
@EnableScheduling
@ConditionalOnProperty(name={"labbuddy.reporting.synthetic-enabled","labbuddy.clinical.synthetic-enabled",
    "labbuddy.reporting.worker-enabled"},havingValue="true")
public class RenderWorker {
    private static final Logger LOG=LoggerFactory.getLogger(RenderWorker.class);
    private final RenderWorkerRepository db;
    private final JsonMapper json;
    private final Path root;

    public RenderWorker(RenderWorkerRepository db,JsonMapper json,
            @Value("${labbuddy.reporting.private-root}") String directory){
        this.db=db;
        this.json=json;
        root=Path.of(directory).toAbsolutePath().normalize();
    }

    @Scheduled(fixedDelay=3000)
    public void poll(){
        try{
            for(int i=0;i<8;i++){
                var claim=db.claim();
                if(claim==null)return;
                var input=db.step(claim,"LOAD",null,null);
                if(input==null)continue;
                try{
                    var snapshot=input.required("snapshot");
                    var layout=json.treeToValue(snapshot.required("layout"),Layout.class);
                    byte[] pdf=ReportPdf.render(layout,snapshot,"SYN-"+input.required("number").asLong());
                    var path=root.resolve(claim.organization().toString()).resolve(claim.branch().toString())
                        .resolve(claim.report()+".pdf");
                    ReportFiles.publish(path,pdf);
                    db.step(claim,"FINISH",ReportFiles.hash(pdf),pdf.length);
                }catch(IOException|RuntimeException failure){
                    LOG.warn("Report generation interrupted ({})",failure.getClass().getSimpleName());
                    db.step(claim,"ERROR",null,null);
                }
            }
        }catch(RuntimeException failure){
            LOG.warn("Report queue unavailable ({})",failure.getClass().getSimpleName());
        }
    }

    /** Retain failed outputs privately. An unknown reference may belong to an incomplete restore. */
    @Scheduled(fixedDelay=3600000,initialDelay=15000)
    public void reconcile(){
        if(!Files.isDirectory(root,LinkOption.NOFOLLOW_LINKS))return;
        var cutoff=Instant.now().minus(Duration.ofHours(24));
        try(var files=Files.walk(root,3)){
            var iterator=files.iterator();
            while(iterator.hasNext()){
                Path file=iterator.next();
                Path relative=root.relativize(file);
                if(relative.getNameCount()!=3 || !Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)
                        || !Files.getLastModifiedTime(file).toInstant().isBefore(cutoff))continue;
                String name=file.getFileName().toString();
                if(!name.matches("[0-9a-f-]{36}\\.pdf|pending-[0-9]+\\.part"))continue;
                try{
                    UUID org=UUID.fromString(relative.getName(0).toString());
                    UUID branch=UUID.fromString(relative.getName(1).toString());
                    if(name.endsWith(".pdf")){
                        String state=db.disposition(org,branch,UUID.fromString(name.substring(0,36)));
                        if(state==null)LOG.warn("Unreferenced report retained for restore review");
                        if(!"FAILED".equals(state))continue;
                    }
                    Path target=root.resolve(".quarantine").resolve(relative);
                    Files.createDirectories(target.getParent());
                    Files.move(file,target);
                }catch(IllegalArgumentException ignored){
                    // Leave unrelated files untouched.
                }catch(FileAlreadyExistsException conflict){
                    LOG.warn("Existing report quarantine entry retained");
                }
            }
        }catch(IOException|RuntimeException failure){
            LOG.warn("Private report reconciliation interrupted ({})",failure.getClass().getSimpleName());
        }
    }
}
