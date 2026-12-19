package com.labbuddy.storage.service;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PrivateLogos {
    private static final int LIMIT = 512 * 1024;
    private final Path root;

    public PrivateLogos(@Value("${LOGO_DIRECTORY:./private/logos}") String directory) {
        root = Path.of(directory).toAbsolutePath().normalize();
    }

    public record Image(byte[] bytes, String digest) {}

    public Image sanitize(MultipartFile file) {
        if (file.getSize() > LIMIT) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        if (!"image/png".equals(file.getContentType())) throw invalid();
        try (var stream = new MemoryCacheImageInputStream(file.getInputStream())) {
            var reader = ImageIO.getImageReadersByFormatName("PNG").next();
            try {
                reader.setInput(stream, true, true);
                int w = reader.getWidth(0), h = reader.getHeight(0);
                if (w < 1 || h < 1 || w > 2048 || h > 2048 || (long)w*h > 1_048_576) throw invalid();
                var clean = new BufferedImage(w,h,BufferedImage.TYPE_INT_ARGB);
                var graphics = clean.createGraphics();
                try { graphics.drawImage(reader.read(0),0,0,null); }
                finally { graphics.dispose(); }
                var out = new ByteArrayOutputStream();
                ImageIO.write(clean,"png",out);
                if (out.size()>LIMIT) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
                byte[] bytes = out.toByteArray();
                return new Image(bytes, digest(bytes));
            } finally { reader.dispose(); }
        } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException badImage) {
            throw invalid();
        }
    }

    private ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    }

    private String digest(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private Path path(UUID organization, UUID id) {
        return root.resolve(organization.toString()).resolve(id+".png");
    }

    public void create(UUID organization, UUID id, Image image) {
        Path target = path(organization,id);
        try {
            Files.createDirectories(target.getParent());
            try (var out = Files.newOutputStream(target,StandardOpenOption.CREATE_NEW)) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCompletion(int status) {
                        if (status == STATUS_ROLLED_BACK) {
                            try { Files.deleteIfExists(target); }
                            catch (IOException failure) { throw new UncheckedIOException(failure); }
                        }
                    }
                });
                out.write(image.bytes());
            }
        } catch (IOException e) { throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE); }
    }

    public byte[] read(UUID organization, UUID id, String expected) {
        try (var input = Files.newInputStream(path(organization,id), LinkOption.NOFOLLOW_LINKS)) {
            byte[] data = input.readNBytes(LIMIT+1);
            if (data.length > LIMIT || !expected.equals(digest(data))) throw new IOException();
            return data;
        } catch (IOException e) { throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE); }
    }
}
