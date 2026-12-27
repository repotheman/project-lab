import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;

import java.nio.charset.StandardCharsets;

class FinancialPdfText {
    public static void main(String[] args) throws Exception {
        try (var document = Loader.loadPDF(System.in.readAllBytes())) {
            System.out.write(new PDFTextStripper().getText(document).getBytes(StandardCharsets.UTF_8));
        }
    }
}
