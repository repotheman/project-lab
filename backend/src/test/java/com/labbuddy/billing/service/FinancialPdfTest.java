package com.labbuddy.billing.service;

import com.labbuddy.billing.dto.FinancialModels.Document;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

class FinancialPdfTest {
    private static final JsonMapper JSON=JsonMapper.builder().build();

    @Test
    void embedsFontsAndExtractsNamesAmountsAndWrappedServicesAcrossPages() throws Exception {
        var item=Map.of("code","SYN-1","label","Synthetic service with a long clinical description ".repeat(8),
            "gross","15.25","discount","1.00","tax","0.15","total","14.40");
        var doc=invoice(Map.of("templateVersion","synthetic-financial-v1","laboratory","Laboratório Évora",
            "branch","Pune","patientName","सीमा पाटिल","customerName","Zoë D’Souza",
            "terms","First line\nSecond line","quote",Map.of("lines",Collections.nCopies(50,item))));
        try (var pdf=Loader.loadPDF(FinancialPdf.render(doc))) {
            String text=new PDFTextStripper().getText(pdf);
            assertTrue(pdf.getNumberOfPages()>1);
            for (String expected:java.util.List.of("Laboratório Évora","सीमा पाटिल","Zoë D’Souza","INR ₹ 14.40",
                "First line","Second line","clinical description","SYNTHETIC DOCUMENT")) {
                assertTrue(text.contains(expected),()->"Missing extracted text: "+expected+"\n"+text.substring(0,400));
            }
            for (var page:pdf.getPages())
                for (var name:page.getResources().getFontNames()) assertTrue(page.getResources().getFont(name).isEmbedded());
        }
    }

    @Test
    void unsupportedTextFailsInsteadOfSilentlyChangingTheDocument() {
        var failure=assertThrows(ResponseStatusException.class,()->FinancialPdf.render(
            invoice(Map.of("templateVersion","synthetic-financial-v1","laboratory","𐍈"))));
        assertEquals("FINANCE_DOCUMENT_UNSUPPORTED_TEXT",failure.getReason());
    }

    private static Document invoice(Map<String,Object> snapshot) {
        return new Document(UUID.randomUUID(),"INVOICE","SYN-INVOICE-0001","INR",new BigDecimal("14.40"),
            Instant.parse("2026-10-01T03:00:00Z"),LocalDate.of(2026,10,1),"Asia/Kolkata",
            UUID.randomUUID(),UUID.randomUUID(),JSON.valueToTree(snapshot));
    }
}
