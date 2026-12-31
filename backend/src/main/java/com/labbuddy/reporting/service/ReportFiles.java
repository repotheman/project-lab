package com.labbuddy.reporting.service;

import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.security.*;
import java.util.*;

public final class ReportFiles {
    private ReportFiles(){}
    public static String hash(byte[] bytes) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
        catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
    public static Path path(String root,Scope s,UUID id){
        return Path.of(root).toAbsolutePath().resolve(s.organization().toString()).resolve(s.branch().toString())
            .resolve(id+".pdf");
    }
    public static byte[] read(Path file,String digest,int length)throws IOException{
        if(!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)||Files.size(file)!=length||length>32_000_000)
            throw new IOException();
        byte[] bytes=Files.readAllBytes(file);
        if(!hash(bytes).equals(digest))throw new IOException();
        return bytes;
    }
    public static void publish(Path file,byte[] data)throws IOException{
        if(data.length>32_000_000)throw new IOException();
        Files.createDirectories(file.getParent());
        Path tmp=Files.createTempFile(file.getParent(),"pending-",".part");
        try {
            try(var stream=FileChannel.open(tmp,StandardOpenOption.WRITE)){
                var buf=java.nio.ByteBuffer.wrap(data);
                while(buf.hasRemaining())stream.write(buf);
                stream.force(true);
            }
            try{ Files.createLink(file,tmp); }catch(FileAlreadyExistsException ignored){ /* verify below */ }
            read(file,hash(data),data.length);
        } finally { Files.deleteIfExists(tmp); }
    }
}
