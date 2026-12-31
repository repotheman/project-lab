package com.labbuddy.reporting.domain;

import com.labbuddy.reporting.dto.Reports.Layout;
import com.labbuddy.reporting.dto.Reports.Mode;
import java.io.*;
import java.util.*;
import net.sf.jasperreports.engine.*;
import net.sf.jasperreports.engine.base.*;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import tools.jackson.databind.JsonNode;

/** Trusted JasperPrint layout, exported with the same embedded font used to measure each cell. */
public final class ReportPdf {
    private static final int WIDTH=595, HEIGHT=842;
    private final JasperPrint print=new JasperPrint();
    private final Layout layout;
    private final PDType0Font font;
    private final String title,identity;
    private final int left,right,bottom,size;
    private int y;
    private JRBasePrintPage page;

    private ReportPdf(Layout layout,PDType0Font font,String title,String identity) {
        this.layout=layout;
        this.font=font;
        this.title=title;
        this.identity=identity;
        size=layout.font();
        left=mm(layout.left());
        right=WIDTH-mm(layout.right());
        bottom=HEIGHT-mm(layout.bottom())-30;
        print.setName("Synthetic laboratory report");
        print.setPageWidth(WIDTH);
        print.setPageHeight(HEIGHT);
    }
    private static int mm(int mm) { return (int)Math.ceil(mm*72/25.4); }
    private void put(String value,int x,int top,int points,String style) {
        var text=new JRBasePrintText(print.getDefaultStyleProvider());
        text.setText(value);
        text.setX(x);
        text.setY(top);
        text.setFontSize((float)points);
        text.setKey(style);
        text.setWidth(right-x);
        text.setHeight(points+5);
        page.addElement(text);
    }
    private List<String> wrap(String input,int width,int points) throws IOException {
        List<String> lines=new ArrayList<>();
        for(String paragraph:input.replace("\r\n","\n").replace('\r','\n').replace('\t',' ').split("\n",-1)){
            StringBuilder line=new StringBuilder();
            float used=0;
            for(int cp:paragraph.codePoints().toArray()){
                String s=Character.toString(cp);
                float advance=font.getStringWidth(s)*points/1000f;
                if(advance>width) throw new IllegalArgumentException("REPORT_GLYPH_TOO_WIDE");
                if(used+advance>width){lines.add(line.toString());line.setLength(0);used=0;}
                line.append(s);
                used+=advance;
            }
            lines.add(line.toString());
        }
        return lines;
    }
    private void header(String line,int x,int points,String style) throws IOException {
        for(String part:wrap(line,right-x,points)){
            put(part,x,y,points,style);
            y+=points+5;
        }
    }
    private void newPage() throws IOException {
        if(print.getPages().size()>=80) throw new IllegalArgumentException("REPORT_TOO_LONG");
        page=new JRBasePrintPage();
        print.addPage(page);
        y=mm(layout.top());
        if(layout.mode()==Mode.DIGITAL){
            int x=left+(layout.logo()==null?0:50);
            header(layout.heading(),x,15,"heading");
            header(layout.contact(),x,9,"body");
            y+=10;
        }
        header(title,left,10,"heading");
        header(identity,left,10,"body");
        y+=5;
        cells(List.of("Parameter","Result","Unit","Reference","Flag"),true);
        if(y+85>bottom) throw new IllegalArgumentException("REPORT_MARGINS");
    }
    private void cells(List<String> row,boolean heading) throws IOException {
        int[] stops={0,27,49,60,80,100};
        int points=heading?9:size;
        List<List<String>> columns=new ArrayList<>();
        int height=1;
        for(int i=0;i<5;i++){
            var lines=wrap(row.get(i),(right-left)*(stops[i+1]-stops[i])/100-6,points);
            columns.add(lines);
            height=Math.max(height,lines.size());
        }
        if(!heading && y+height*(points+4)>bottom) newPage();
        for(int j=0;j<height;j++){
            if(!heading && y+points+4>bottom) newPage();
            for(int i=0;i<5;i++){
                if(j<columns.get(i).size()){
                    put(columns.get(i).get(j),left+(right-left)*stops[i]/100,y,points,
                        heading?"heading":i==4 && !row.get(i).equals("WITHIN")?"flag":"body");
                }
            }
            y+=points+4;
        }
        y+=5;
    }
    private void paragraph(String value,boolean heading) throws IOException {
        for(String part:wrap(value,right-left,size)){
            if(y+(heading?50:18)>bottom)newPage();
            put(part,left,y,size,heading?"heading":"body");
            y+=size+5;
        }
    }
    private static String text(JsonNode node,String field){
        return node.path(field).asText("");
    }
    private void section(JsonNode line) throws IOException {
        y+=6;
        paragraph(text(line,"test")+"  /  Revision "+text(line,"revision"),true);
        Set<String> samples=new LinkedHashSet<>();
        for(var sample:line.path("samples")) samples.add(text(sample,"sampleNumber"));
        paragraph("Specimen  "+String.join(", ",samples),false);
        var values=line.path("values");
        Set<String> shown=new HashSet<>();
        for(var parameter:line.path("parameters")){
            String code=text(parameter,"code");
            if(!values.has(code))continue;
            if(!shown.add(code))throw new IllegalArgumentException("REPORT_PARAMETER_DUPLICATE");
            var v=values.get(code);
            cells(List.of(text(parameter,"label")+(v.path("calculated").asBoolean()?" (calc.)":""),
                text(v,"value"),text(v,"unit"),text(v,"reference"),text(v,"flag")),false);
        }
        if(shown.isEmpty()||shown.size()!=values.size())throw new IllegalArgumentException("REPORT_PARAMETER_MISMATCH");
        if(!text(line,"observations").isBlank())paragraph("Observations  "+text(line,"observations"),false);
        var signer=line.path("signer");
        paragraph("Authorized by "+text(signer,"name")+"  /  "+text(signer,"time"),false);
    }
    /** Return visibly marked preview pages without sending unreleased PDF bytes. */
    public static List<String> reviewPages(byte[] preview) throws IOException {
        try(var doc=org.apache.pdfbox.Loader.loadPDF(preview)){
            var renderer=new org.apache.pdfbox.rendering.PDFRenderer(doc);
            List<String> pages=new ArrayList<>();
            int remaining=16_000_000;
            for(int i=0;i<doc.getNumberOfPages();i++){
                var image=renderer.renderImageWithDPI(i,110);
                var out=new ByteArrayOutputStream();
                if(!javax.imageio.ImageIO.write(image,"png",out) || (remaining-=out.size())<0)
                    throw new IOException("Preview too large");
                pages.add(Base64.getEncoder().encodeToString(out.toByteArray()));
            }
            return List.copyOf(pages);
        }
    }
    public static byte[] render(Layout layout,JsonNode snapshot,String number) throws IOException {
        var lines=snapshot.path("lines");
        var first=lines.get(0);
        try(var doc=new PDDocument();var stream=ReportPdf.class.getResourceAsStream("/fonts/NotoSans-Regular.ttf")){
            var font=PDType0Font.load(doc,Objects.requireNonNull(stream));
            var model=new ReportPdf(layout,font,"SYNTHETIC  /  "+number+
                (snapshot.path("partial").asBoolean()?"  /  PARTIAL":"")+
                (snapshot.hasNonNull("previous")?"  /  AMENDED":""),
                text(first,"name")+"    "+text(first,"number")+"    "+text(first.path("demographics"),"birthDate")+
                "   "+text(first.path("demographics"),"sex"));
            model.newPage();
            if(snapshot.hasNonNull("previous")) model.paragraph("Amends "+text(snapshot,"previousNumber")+"  "+text(snapshot,"reason"),false);
            for(var line:lines) model.section(line);
            model.export(doc);
            // Record.hashCode includes the enum's JVM-local identity. Derive the PDF
            // identifier from the persisted JSON instead, including the frozen layout.
            var content=(number+"\n"+snapshot).getBytes(java.nio.charset.StandardCharsets.UTF_8);
            byte[] digest;
            try { digest=java.security.MessageDigest.getInstance("SHA-256").digest(content); }
            catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
            var identifier=new org.apache.pdfbox.cos.COSString(Arrays.copyOf(digest,16));
            var ids=new org.apache.pdfbox.cos.COSArray();
            ids.add(identifier);
            ids.add(identifier);
            doc.getDocument().getTrailer().setItem(org.apache.pdfbox.cos.COSName.ID,ids);
            var out=new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        }
    }
    private void export(PDDocument doc) throws IOException {
        int index=0;
        for(var sheet:print.getPages()){
            page=(JRBasePrintPage)sheet;
            var paper=new PDPage(PDRectangle.A4);
            doc.addPage(paper);
            put("Page "+(++index)+" / "+print.getPages().size(),right-68,bottom+12,9,"body");
            if(layout.mode()==Mode.DIGITAL){
                var footer=wrap(layout.footer(),right-left-78,8);
                if(footer.size()>2)throw new IllegalArgumentException("REPORT_FOOTER_TOO_LONG");
                for(int i=0;i<footer.size();i++)put(footer.get(i),left,bottom+12+i*10,8,"body");
            }
            try(var canvas=new PDPageContentStream(doc,paper)){
                if(layout.mode()==Mode.PDF) image(doc,canvas,layout.background(),0,0,WIDTH,HEIGHT);
                if(layout.mode()==Mode.DIGITAL && layout.logo()!=null)
                    image(doc,canvas,layout.logo(),left,HEIGHT-mm(layout.top())-39,39,39);
                for(var element:sheet.getElements()){
                    JRPrintText t=(JRPrintText)element;
                    canvas.beginText();
                    canvas.setFont(font,t.getFontSize());
                    canvas.setNonStrokingColor(switch(t.getKey()){
                        case "flag" -> new java.awt.Color(155,32,28);
                        case "heading" -> new java.awt.Color(10,89,76);
                        default -> new java.awt.Color(24,34,39);
                    });
                    canvas.newLineAtOffset(t.getX(),HEIGHT-t.getY()-t.getFontSize());
                    canvas.showText(t.getFullText());
                    canvas.endText();
                }
            }
        }
    }
    private static void image(PDDocument doc,PDPageContentStream canvas,String png,int x,int y,int w,int h)throws IOException{
        var image=PDImageXObject.createFromByteArray(doc,Base64.getDecoder().decode(png),"artwork");
        canvas.drawImage(image,x,y,w,h);
    }
}
