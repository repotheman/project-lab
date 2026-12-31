package com.labbuddy.specimen.service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.multipdf.PDFMergerUtility;
import java.util.Locale;
import java.util.UUID;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class SyntheticSpecimenLabel {
    private static final String HEX="0123456789ABCDEF";
    private static final int[] CODE_39={0x034,0x121,0x061,0x160,0x031,0x130,0x070,0x025,
        0x124,0x064,0x109,0x049,0x148,0x019,0x118,0x058};
    private static final int STOP_OR_START=0x094;

    private SyntheticSpecimenLabel() {}

    static String barcode(UUID specimen) {
        return specimen.toString().replace("-","").toUpperCase(Locale.ROOT);
    }

    static byte[] combine(List<byte[]> labels) {
        if (labels.size()==1) return labels.getFirst();
        try (var document=new PDDocument(); var output=new ByteArrayOutputStream()) {
            var merger=new PDFMergerUtility();
            for (var bytes:labels) {
                try (var label=Loader.loadPDF(bytes)) {
                    merger.appendDocument(document,label);
                }
            }
            document.save(output);
            return output.toByteArray();
        } catch (IOException failed) {
            throw new IllegalStateException("Cannot assemble archived labels",failed);
        }
    }

    static byte[] render(String number, UUID specimen, int width, int height, String brand) {
        try (var document=new PDDocument(); var result=new ByteArrayOutputStream()) {
            var page=new PDPage(new PDRectangle(width,height));
            document.addPage(page);
            try (var canvas=new PDPageContentStream(document,page)) {
                text(canvas,brand,10,height-16);
                text(canvas,number,9,10);
                String code=barcode(specimen);
                int symbols=code.length()+2;
                float module=(width-22f)/(symbols*13+20);
                float x=11+10*module;
                for (int position=0;position<symbols;position++) {
                    int pattern=position==0 || position==symbols-1 ? STOP_OR_START :
                        CODE_39[HEX.indexOf(code.charAt(position-1))];
                    for (int run=0;run<9;run++) {
                        float span=(pattern & (1<<(8-run)))==0 ? module : 2*module;
                        if (run%2==0) canvas.addRect(x,25,span,height-49);
                        x+=span;
                    }
                    x+=module;
                }
                canvas.fill();
            }
            document.save(result);
            return result.toByteArray();
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_LABEL_UNSUPPORTED_TEXT");
        } catch (IOException failed) {
            throw new IllegalStateException("Synthetic specimen label rendering failed",failed);
        }
    }

    private static void text(PDPageContentStream canvas, String text, int size, float y) throws IOException {
        canvas.beginText();
        canvas.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA),size);
        canvas.newLineAtOffset(11,y);
        canvas.showText(text);
        canvas.endText();
    }
}
