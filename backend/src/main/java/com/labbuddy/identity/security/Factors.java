package com.labbuddy.identity.security;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public final class Factors {
    private final byte[] key;
    private final SecureRandom random = new SecureRandom();

    public Factors(@Value("${AUTH_KEY}") String hex) {
        if (!hex.matches("[0-9a-fA-F]{64}")) throw new IllegalStateException("AUTH_KEY must be 32 bytes in hex");
        key = HexFormat.of().parseHex(hex);
    }

    public String digest(String text) {
        try {
            Mac h = Mac.getInstance("HmacSHA256");
            h.init(new SecretKeySpec(key, "HmacSHA256"));
            return HexFormat.of().formatHex(h.doFinal(text.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    public byte[] seal(UUID actor, byte[] secret) {
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        byte[] ciphertext = crypt(actor, Cipher.ENCRYPT_MODE, nonce, secret);
        return ByteBuffer.allocate(12 + ciphertext.length).put(nonce).put(ciphertext).array();
    }

    private byte[] crypt(UUID actor, int mode, byte[] nonce, byte[] data) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            cipher.updateAAD(actor.toString().getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(data);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Authenticator unavailable", e);
        }
    }

    public long match(UUID actor, byte[] encrypted, String otp, long seconds) {
        if (otp == null || !otp.matches("[0-9]{6}")) return -1;
        byte[] secret = crypt(actor, Cipher.DECRYPT_MODE, Arrays.copyOf(encrypted, 12),
            Arrays.copyOfRange(encrypted, 12, encrypted.length));
        try {
            for (long step = seconds / 30 - 1; step <= seconds / 30 + 1; step++) {
                if (MessageDigest.isEqual(code(secret, step).getBytes(StandardCharsets.US_ASCII),
                        otp.getBytes(StandardCharsets.US_ASCII))) return step;
            }
            return -1;
        } finally {
            Arrays.fill(secret, (byte) 0);
        }
    }

    public static String code(byte[] secret, long step) {
        try {
            Mac hmac = Mac.getInstance("HmacSHA1");
            hmac.init(new SecretKeySpec(secret, "HmacSHA1"));
            byte[] bytes = hmac.doFinal(ByteBuffer.allocate(8).putLong(step).array());
            int offset = bytes[bytes.length - 1] & 15;
            int value = ByteBuffer.wrap(bytes, offset, 4).getInt() & 0x7fffffff;
            return String.format(Locale.ROOT, "%06d", value % 1_000_000);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
