package com.labbuddy.specimen.service;

import java.util.List;
import java.util.UUID;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class SyntheticSpecimenLabelTest {
    @Test
    void preservesLabelOrderSizeAndOriginalPageContent() throws Exception {
        byte[] first=SyntheticSpecimenLabel.render("FIRST",UUID.randomUUID(),420,120,"Demo");
        byte[] second=SyntheticSpecimenLabel.render("SECOND",UUID.randomUUID(),400,100,"Demo");
        assertArrayEquals(first,SyntheticSpecimenLabel.combine(List.of(first)));
        try (var pdf=Loader.loadPDF(SyntheticSpecimenLabel.combine(List.of(second,first)));
             var source=Loader.loadPDF(second)) {
            assertEquals(2,pdf.getNumberOfPages());
            assertEquals(400,pdf.getPage(0).getMediaBox().getWidth());
            assertEquals(420,pdf.getPage(1).getMediaBox().getWidth());
            assertArrayEquals(source.getPage(0).getContents().readAllBytes(),pdf.getPage(0).getContents().readAllBytes());
            var text=new PDFTextStripper().getText(pdf);
            assertTrue(text.contains("SECOND") && text.indexOf("SECOND")<text.indexOf("FIRST"));
        }
    }
}
