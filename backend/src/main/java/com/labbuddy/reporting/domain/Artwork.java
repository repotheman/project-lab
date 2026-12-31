package com.labbuddy.reporting.domain;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.cos.*;
import org.apache.pdfbox.rendering.PDFRenderer;

/** Import only pixels. No uploaded PDF objects enter the released file. */
public final class Artwork {
    private Artwork(){}
    public static String raster(String data,boolean pdf) throws IOException {
        byte[] bytes=Base64.getDecoder().decode(data);
        if(bytes.length==0 || bytes.length>(pdf?2_000_000:240_000)) throw new IOException();
        Path dir=Files.createTempDirectory("report-art-");
        Path in=dir.resolve("in"), out=dir.resolve("out.png");
        try{
            Files.write(in,bytes,StandardOpenOption.CREATE_NEW);
            String cp=System.getProperty("java.class.path");
            var args=new ArrayList<>(List.of(Path.of(System.getProperty("java.home"),"bin","java").toString(),
                "-Xmx128m","-Djava.awt.headless=true","-cp",cp));
            if(cp.endsWith(".jar")&&!cp.contains(File.pathSeparator)){
                args.add("-Dloader.main="+Artwork.class.getName());
                args.add("org.springframework.boot.loader.launch.PropertiesLauncher");
            } else args.add(Artwork.class.getName());
            args.addAll(List.of(in.toString(),out.toString(),String.valueOf(pdf)));
            ProcessBuilder pb=new ProcessBuilder(args).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD);
            pb.environment().keySet().removeIf(k->!Set.of("SYSTEMROOT","WINDIR","TEMP","TMP","PATH").contains(k.toUpperCase(Locale.ROOT)));
            Process child=pb.start();
            try {
                if(!child.waitFor(12,TimeUnit.SECONDS)||child.exitValue()!=0||Files.size(out)>(pdf?2_250_000:262_500))throw new IOException();
                return Base64.getEncoder().encodeToString(Files.readAllBytes(out));
            } catch(InterruptedException e){Thread.currentThread().interrupt();throw new IOException(e);}
            finally {if(child.isAlive())child.destroyForcibly();}
        } finally {Files.deleteIfExists(in);Files.deleteIfExists(out);Files.deleteIfExists(dir);}
    }
    private static final Set<String> DENY=Set.of("A","AA","OpenAction","AcroForm","Annots","JS","JavaScript","XFA",
        "EmbeddedFiles","EmbeddedFile","Filespec","EF","Launch","URI","RichMedia","F","FFilter","GoToR","SubmitForm","AF");
    private static void check(COSBase obj,Set<COSBase> seen,int depth,long[] remaining)throws IOException{
        if(obj==null || !seen.add(obj))return;
        if(depth>48 || seen.size()>20000)throw new IOException();
        if(obj instanceof COSObject ref)check(ref.getObject(),seen,depth+1,remaining);
        if(obj instanceof COSArray a) for(var v:a)check(v,seen,depth+1,remaining);
        if(obj instanceof COSDictionary dict){
            for(var k:dict.keySet()){
                if(DENY.contains(k.getName()))throw new IOException();
                check(dict.getDictionaryObject(k),seen,depth+1,remaining);
            }
            if(dict instanceof COSStream stream){
                try(var input=stream.createInputStream()){
                    byte[] b=new byte[8192];
                    for(int n;(n=input.read(b))!=-1;)if((remaining[0]-=n)<0)throw new IOException();
                }
            }
        }
    }
    public static void main(String[] args)throws IOException{
        ImageIO.setUseCache(false);
        BufferedImage image;
        byte[] data=Files.readAllBytes(Path.of(args[0]));
        if(Boolean.parseBoolean(args[2])){
            if(!new String(data,0,5,java.nio.charset.StandardCharsets.US_ASCII).equals("%PDF-"))throw new IOException();
            try(var doc=Loader.loadPDF(data)){
                if(doc.isEncrypted()||doc.getNumberOfPages()!=1)throw new IOException();
                var p=doc.getPage(0);
                for(var box:List.of(p.getCropBox(),p.getMediaBox()))
                    if(Math.abs(box.getWidth()-595)>2||Math.abs(box.getHeight()-842)>2||p.getRotation()!=0||p.getUserUnit()!=1)
                        throw new IOException();
                check(doc.getDocument().getTrailer(),Collections.newSetFromMap(new IdentityHashMap<>()),0,new long[]{16_000_000});
                image=new PDFRenderer(doc).renderImageWithDPI(0,144);
            }
        } else {
            if(data[0]!=(byte)137||data[1]!=80||data[2]!=78||data[3]!=71)throw new IOException();
            image=ImageIO.read(new ByteArrayInputStream(data));
            if(image==null||image.getHeight()>1200||image.getWidth()>1200)throw new IOException();
        }
        if(!ImageIO.write(image,"png",new File(args[1])))throw new IOException();
    }
}
