import java.util.ArrayList;
import java.util.Map;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;

class SpecimenLabelBarcode {
    private static final Map<Integer,Character> SYMBOLS=Map.ofEntries(
        Map.entry(0x034,'0'),Map.entry(0x121,'1'),Map.entry(0x061,'2'),Map.entry(0x160,'3'),
        Map.entry(0x031,'4'),Map.entry(0x130,'5'),Map.entry(0x070,'6'),Map.entry(0x025,'7'),
        Map.entry(0x124,'8'),Map.entry(0x064,'9'),Map.entry(0x109,'A'),Map.entry(0x049,'B'),
        Map.entry(0x148,'C'),Map.entry(0x019,'D'),Map.entry(0x118,'E'),Map.entry(0x058,'F'),Map.entry(0x094,'*')
    );

    public static void main(String[] args) throws Exception {
        try (var pdf=Loader.loadPDF(System.in.readAllBytes())) {
            var image=new PDFRenderer(pdf).renderImageWithDPI(0,600);
            int y=image.getHeight()/2;
            var runs=new ArrayList<Integer>();
            boolean ink=false;
            int start=-1;
            for (int x=0;x<image.getWidth();x++) {
                boolean current=(image.getRGB(x,y)&0xff)<128;
                if (current!=ink) {
                    if (start>=0) runs.add(x-start);
                    start=x;
                    ink=current;
                }
            }
            if (runs.size()!=339) throw new IllegalArgumentException("Unexpected number of Code 39 runs");
            double narrow=runs.stream().sorted().limit(169).mapToInt(Integer::intValue).average().orElseThrow();
            var result=new StringBuilder();
            for (int i=0;i<runs.size();i+=10) {
                int symbol=0;
                for (int j=0;j<9;j++) symbol=(symbol<<1)+(runs.get(i+j)>1.5*narrow ? 1 : 0);
                var decoded=SYMBOLS.get(symbol);
                if (decoded==null) throw new IllegalArgumentException("Unrecognized Code 39 symbol");
                result.append(decoded);
            }
            if (!result.toString().matches("\\*[0-9A-F]{32}\\*")) throw new IllegalArgumentException("Malformed barcode");
            System.out.print(result.substring(1,33));
        }
    }
}
