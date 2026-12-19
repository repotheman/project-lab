package com.labbuddy;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.spi.ToolProvider;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

/** Inspect production bytecode, including method bodies, without loading a Spring context. */
class ArchitectureTest {
    private static final String ROOT = "com.labbuddy.";
    private static final Set<String> LAYERS = Set.of("controller","service","repository","domain","entity",
        "dto","mapper","operator","config","security","exception","tenancy");

    @Test void packagesReflectResponsibilities() throws Exception {
        Path root = Path.of("target/classes/com/labbuddy");
        try (var files = Files.walk(root)) {
            var classes = files.filter(p -> p.toString().endsWith(".class"))
                .filter(p -> !p.toString().contains("$") && !p.endsWith("package-info.class"))
                .map(root::relativize).toList();
            assertFalse(classes.isEmpty());
            for (var file : classes) {
                if (file.endsWith("LabBuddyApplication.class")) continue;
                assertTrue(file.getNameCount()>=3 && LAYERS.contains(file.getName(1).toString()),file.toString());
                String layer = file.getName(1).toString();
                String name = file.getFileName().toString();
                for (String suffix : List.of("Controller","Repository","Service","Mapper")) {
                    if (name.endsWith(suffix+".class")) assertEquals(suffix.toLowerCase(Locale.ROOT),layer,file.toString());
                }
                if (name.endsWith("Request.class") || name.endsWith("Response.class"))
                    assertEquals("dto",layer,file.toString());
            }
        }
    }

    @Test void modulesAreAcyclicAndPersistenceIsInternal() {
        var jdeps = ToolProvider.findFirst("jdeps").orElseThrow();
        var output = new StringWriter();
        var writer = new PrintWriter(output);
        int exit = jdeps.run(writer,writer,"-verbose:class","-filter:none","target/classes");
        assertEquals(0,exit,output::toString);
        Map<String,Set<String>> graph = new HashMap<>();
        for (String line : output.toString().lines().toList()) {
            String[] parts = line.trim().split("\\s+");
            if (parts.length<3 || !parts[0].startsWith(ROOT) || !parts[1].equals("->")) continue;
            String[] source = parts[0].substring(ROOT.length()).split("\\.");
            if (source.length<3) continue;
            String target = parts[2];
            boolean persistence = target.startsWith("org.springframework.jdbc.core.") ||
                target.startsWith("org.springframework.data.jpa.") || target.startsWith("jakarta.persistence.");
            if (persistence) assertTrue(Set.of("repository","entity","config","operator","tenancy").contains(source[1]),line);
            if (!target.startsWith(ROOT)) continue;
            String[] dest = target.substring(ROOT.length()).split("\\.");
            if (dest.length<3) continue;
            if ("controller".equals(source[1])) {
                assertFalse(Set.of("repository","entity","operator").contains(dest[1]),line);
            }
            if ("service".equals(source[1]) || "repository".equals(source[1])) {
                assertNotEquals("controller",dest[1],line);
            }
            if ("dto".equals(source[1])) assertEquals("dto",dest[1],line);
            if (!source[0].equals(dest[0])) {
                assertFalse(Set.of("repository","entity","operator","controller").contains(dest[1]),line);
                graph.computeIfAbsent(source[0],ignored -> new HashSet<>()).add(dest[0]);
            }
        }
        assertTrue(graph.getOrDefault("organization",Set.of()).contains("shared"),"No organization dependencies scanned");
        for (String module : graph.keySet()) checkCycles(module,graph,new LinkedHashSet<>());
    }

    private void checkCycles(String module, Map<String,Set<String>> graph, Set<String> path) {
        assertTrue(path.add(module),()->"Module cycle "+path+" -> "+module);
        for (String next : graph.getOrDefault(module,Set.of())) checkCycles(next,graph,path);
        path.remove(module);
    }
}
