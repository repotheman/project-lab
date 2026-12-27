package com.labbuddy.billing.service;

import com.labbuddy.billing.dto.FinancialModels.Document;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.ZoneId;
import java.text.BreakIterator;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.apache.pdfbox.cos.COSDictionary;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.documentinterchange.markedcontent.PDPropertyList;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public final class FinancialPdf {
    private static final int FONT_SIZE=10;
    private static final int LINES_PER_PAGE=49;
    private static final float TEXT_WIDTH=PDRectangle.A4.getWidth()-70;

    private FinancialPdf() {}

    public static byte[] render(Document snapshot) {
        var data=snapshot.snapshot();
        if (!"synthetic-financial-v1".equals(data.path("templateVersion").asText()))
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"FINANCE_TEMPLATE_UNAVAILABLE");
        var lines=new ArrayList<String>();
        lines.add("SYNTHETIC DOCUMENT - FOR VERIFICATION");
        lines.add(snapshot.kind()+"  "+snapshot.number());
        lines.add(data.path("laboratory").asText()+" / "+data.path("branch").asText());
        lines.add(snapshot.postedAt().atZone(ZoneId.of(snapshot.zone())).toString());
        lines.add("Recorded by "+snapshot.actor());
        for (String key:List.of("customerName","patientName","billingLabel","invoiceNumber","expiresAt","method","reason","terms")) {
            var field=data.path(key);
            if (field.isTextual()) lines.add(field.asText());
        }
        for (var item:data.path("quote").path("lines")) {
            lines.add(item.path("code").asText()+" "+item.path("label").asText());
            lines.add("Gross "+item.path("gross").asText()+"  Discount "+item.path("discount").asText()
                +"  Tax "+item.path("tax").asText()+"  Total "+item.path("total").asText());
        }
        String currency="INR".equals(snapshot.currency()) ? "INR ₹" : snapshot.currency();
        lines.add("Total "+currency+" "+snapshot.amount().toPlainString());
        try (var pdf=new PDDocument(); var output=new ByteArrayOutputStream()) {
            var fonts=new EnumMap<Character.UnicodeScript,PDType0Font>(Character.UnicodeScript.class);
            fonts.put(Character.UnicodeScript.LATIN,load(pdf,"NotoSans"));
            var layout=new ArrayList<String>();
            for (String line:lines)
                for (String paragraph:line.split("\\R",-1)) wrap(pdf,fonts,paragraph,layout);
            for (int start=0;start<layout.size();start+=LINES_PER_PAGE) {
                var page=new PDPage(PDRectangle.A4);
                pdf.addPage(page);
                try (var stream=new PDPageContentStream(pdf,page)) {
                    stream.beginText();
                    stream.setLeading(15);
                    stream.newLineAtOffset(35,800);
                    for (String line:layout.subList(start,Math.min(start+LINES_PER_PAGE,layout.size()))) {
                        var actual=new COSDictionary();
                        actual.setString(COSName.ACTUAL_TEXT,line);
                        stream.beginMarkedContent(COSName.getPDFName("Span"),PDPropertyList.create(actual));
                        for (var run:runs(pdf,fonts,line)) {
                            stream.setFont(run.font(),FONT_SIZE);
                            stream.showText(run.text());
                        }
                        stream.endMarkedContent();
                        stream.newLine();
                    }
                    stream.endText();
                }
            }
            pdf.save(output);
            return output.toByteArray();
        } catch (IllegalArgumentException unsupportedText) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"FINANCE_DOCUMENT_UNSUPPORTED_TEXT");
        } catch (IOException failure) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"FINANCE_DOCUMENT_UNAVAILABLE");
        }
    }

    private record Run(PDType0Font font,String text) {}

    private static PDType0Font load(PDDocument pdf,String family) throws IOException {
        try (var input=FinancialPdf.class.getResourceAsStream("/fonts/"+family+"-Regular.ttf")) {
            if (input==null) throw new IOException("Missing financial PDF font");
            return PDType0Font.load(pdf,input);
        }
    }

    private static List<Run> runs(PDDocument pdf,Map<Character.UnicodeScript,PDType0Font> fonts,String value) throws IOException {
        var result=new ArrayList<Run>();
        var current=Character.UnicodeScript.LATIN;
        int start=0;
        for (int offset=0;offset<value.length();) {
            int character=value.codePointAt(offset);
            var script=Character.UnicodeScript.of(character);
            if (script==Character.UnicodeScript.INHERITED) script=current;
            if (script==Character.UnicodeScript.COMMON) script=Character.UnicodeScript.LATIN;
            if (script!=current) {
                if (offset>start) result.add(new Run(fonts.get(current),value.substring(start,offset)));
                if (!fonts.containsKey(script)) {
                    var family=switch (script) {
                        case DEVANAGARI -> "NotoSansDevanagari";
                        case BENGALI -> "NotoSansBengali";
                        case GUJARATI -> "NotoSansGujarati";
                        default -> throw new IllegalArgumentException("Unsupported document script");
                    };
                    fonts.put(script,load(pdf,family));
                }
                current=script;
                start=offset;
            }
            offset+=Character.charCount(character);
        }
        if (start<value.length()) result.add(new Run(fonts.get(current),value.substring(start)));
        return result;
    }

    private static float width(PDDocument pdf,Map<Character.UnicodeScript,PDType0Font> fonts,String text) throws IOException {
        float total=0;
        for (var run:runs(pdf,fonts,text)) total+=run.font().getStringWidth(run.text())*FONT_SIZE/1000;
        return total;
    }

    private static void wrap(PDDocument pdf,Map<Character.UnicodeScript,PDType0Font> fonts,String text,
                             List<String> lines) throws IOException {
        var boundary=BreakIterator.getLineInstance(Locale.ROOT);
        boundary.setText(text);
        int lineStart=0;
        for (int end=boundary.first(), next=boundary.next();next!=BreakIterator.DONE;end=next,next=boundary.next()) {
            if (width(pdf,fonts,text.substring(lineStart,next))<=TEXT_WIDTH) continue;
            if (end>lineStart) {
                lines.add(text.substring(lineStart,end).stripTrailing());
                lineStart=end;
            }
            if (width(pdf,fonts,text.substring(lineStart,next))<=TEXT_WIDTH) continue;
            var clusters=BreakIterator.getCharacterInstance(Locale.ROOT);
            clusters.setText(text.substring(lineStart,next));
            int segmentStart=lineStart;
            for (int left=clusters.first(), right=clusters.next();right!=BreakIterator.DONE;left=right,right=clusters.next()) {
                if (width(pdf,fonts,text.substring(segmentStart,lineStart+right))<=TEXT_WIDTH) continue;
                if (lineStart+left==segmentStart) throw new IllegalArgumentException("Document glyph exceeds content width");
                lines.add(text.substring(segmentStart,lineStart+left));
                segmentStart=lineStart+left;
            }
            lineStart=segmentStart;
        }
        lines.add(text.substring(lineStart).stripTrailing());
    }
}
