package com.labbuddy.reporting;

import com.labbuddy.reporting.domain.ReportPdf;
import com.labbuddy.reporting.dto.Reports.*;
import com.labbuddy.reporting.service.ReportFiles;
import java.io.IOException;
import java.nio.file.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class ReportPdfTest {
    @Test void repeatedIdentityAndPrecision()throws Exception{
        var snapshot=new JsonMapper().readTree("""
            {"partial":true,"lines":[{"name":"Demo Patient","number":"PT-101","test":"Synthetic panel","revision":2,
             "parameters":[{"code":"X","label":"Sample value"}],"values":{"X":{"value":"12.500","unit":"U","flag":"HIGH"}},
             "signer":{"name":"Demo Reviewer","time":"Dec 2026"},"observations":"OBS"}]}
            """.replace("OBS","Observation ".repeat(400)));
        for(Mode mode:new Mode[]{Mode.DIGITAL,Mode.PREPRINTED}){
            var layout=new Layout(mode,"Example Laboratory","contact","footer",16,18,16,16,10,true,true,false,null,null);
            byte[] pdf=ReportPdf.render(layout,snapshot,"SYN-11");
            assertArrayEquals(pdf,ReportPdf.render(layout,snapshot,"SYN-11"));
            var pages=ReportPdf.reviewPages(ReportPdf.render(layout,snapshot,"PREVIEW"));
            assertTrue(pages.size()>1);
            assertTrue(pages.stream().allMatch(page->page.startsWith("iVBOR")));
            try(var document=Loader.loadPDF(pdf)){
                assertTrue(document.getNumberOfPages()>1);
                String content=new PDFTextStripper().getText(document);
                assertTrue(content.contains("12.500"));
                assertTrue(content.contains("Demo Reviewer"));
                assertEquals(document.getNumberOfPages(),content.split("PT-101",-1).length-1);
                assertEquals(mode==Mode.DIGITAL,content.contains("Example Laboratory"));
            }
        }
    }
    @Test void publicationNeverReplacesExistingBytes(@TempDir Path dir)throws Exception{
        Path file=dir.resolve("report.pdf");
        byte[] original={1,2,3};
        ReportFiles.publish(file,original);
        ReportFiles.publish(file,original);
        assertThrows(IOException.class,()->ReportFiles.publish(file,new byte[]{4,5,6}));
        assertArrayEquals(original,Files.readAllBytes(file));
        Files.write(file,new byte[]{4,5,6});
        assertThrows(IOException.class,()->ReportFiles.read(file,ReportFiles.hash(original),3));
    }
}
