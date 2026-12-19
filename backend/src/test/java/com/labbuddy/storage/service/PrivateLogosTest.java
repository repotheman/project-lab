package com.labbuddy.storage.service;

import static org.junit.jupiter.api.Assertions.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.*;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.*;
import org.springframework.web.server.ResponseStatusException;

class PrivateLogosTest {
    @TempDir Path root;

    MockMultipartFile png(int width, int height) throws Exception {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width,height,BufferedImage.TYPE_INT_RGB),"png",out);
        out.write("untrusted trailing data".getBytes());
        return new MockMultipartFile("file","../../logo.png","image/png",out.toByteArray());
    }

    @Test void rejectsInvalidAndOversizedImages() throws Exception {
        var logos = new PrivateLogos(root.toString());
        for (var file : new MockMultipartFile[] {png(2049,1),png(1500,1000),
                new MockMultipartFile("file","a.png","image/png","<svg/>".getBytes()),
                new MockMultipartFile("file","a.svg","image/svg+xml",png(1,1).getBytes())})
            assertEquals(415,assertThrows(ResponseStatusException.class,()->logos.sanitize(file)).getStatusCode().value());
        assertEquals(413,assertThrows(ResponseStatusException.class,()->logos.sanitize(
            new MockMultipartFile("file",new byte[524289]))).getStatusCode().value());
    }

    @Test void canonicalizesIsolatesAndRollsBack() throws Exception {
        var logos = new PrivateLogos(root.toString());
        var image = logos.sanitize(png(10,10));
        assertFalse(new String(image.bytes(),java.nio.charset.StandardCharsets.ISO_8859_1).contains("untrusted"));
        UUID org = UUID.randomUUID(), id = UUID.randomUUID();
        TransactionSynchronizationManager.initSynchronization();
        try {
            logos.create(org,id,image);
            assertArrayEquals(image.bytes(),logos.read(org,id,image.digest()));
            assertThrows(ResponseStatusException.class,()->logos.read(UUID.randomUUID(),id,image.digest()));
            assertThrows(ResponseStatusException.class,()->logos.create(org,id,image));
            assertThrows(ResponseStatusException.class,()->logos.read(org,id,"bad"));
            TransactionSynchronizationManager.getSynchronizations().forEach(
                sync->sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
            assertFalse(Files.exists(root.resolve(org.toString()).resolve(id+".png")));
        } finally { TransactionSynchronizationManager.clearSynchronization(); }
    }
}
