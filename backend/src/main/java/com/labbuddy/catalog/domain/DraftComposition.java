package com.labbuddy.catalog.domain;

import java.util.*;

/** Structural simulation only. A profile describes presentation and never contributes a billable item. */
public final class DraftComposition {
    private DraftComposition() {}

    public enum Kind { PROFILE, PACKAGE }
    public enum Issue { DUPLICATE_COMPONENT, REVISION_CONFLICT, PACKAGE_OVERLAP, STANDALONE_OVERLAP }

    public record Component(UUID organization, UUID test, UUID revision) {
        public Component {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(test);
            Objects.requireNonNull(revision);
        }
    }

    public record Group(UUID organization, Kind kind, UUID revision, List<Component> components) {
        public Group {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(kind);
            Objects.requireNonNull(revision);
            components=List.copyOf(components);
            if (components.isEmpty()) throw new IllegalArgumentException("Empty group");
        }
    }

    /** Inputs must be projected from one tenant's exact revision archive. No lookup by display code. */
    public static Map<UUID,Set<Issue>> inspect(UUID organization, Set<Component> archive,
                                              List<Group> groups, List<Component> standalone) {
        Objects.requireNonNull(organization);
        var index=new HashMap<UUID,Component>();
        for (var item:archive) {
            if (!organization.equals(item.organization) || index.putIfAbsent(item.revision,item)!=null)
                throw new IllegalArgumentException("Invalid revision archive");
        }
        var findings=new LinkedHashMap<UUID,Set<Issue>>();
        var selected=new HashMap<UUID,UUID>();
        var bundled=new HashSet<UUID>();
        var revisions=new EnumMap<Kind,Set<UUID>>(Kind.class);
        for (var group:groups) {
            if (!organization.equals(group.organization) ||
                !revisions.computeIfAbsent(group.kind,k->new HashSet<>()).add(group.revision))
                throw new IllegalArgumentException("Invalid group selection");
            var members=new HashSet<UUID>();
            for (var item:group.components) {
                inspectRevision(item,index,selected,findings);
                if (!members.add(item.test)) {
                    flag(findings,item.test,Issue.DUPLICATE_COMPONENT);
                } else if (group.kind==Kind.PACKAGE && !bundled.add(item.test)) {
                    flag(findings,item.test,Issue.PACKAGE_OVERLAP);
                }
            }
        }
        var single=new HashSet<UUID>();
        for (var item:standalone) {
            inspectRevision(item,index,selected,findings);
            if (!single.add(item.test)) flag(findings,item.test,Issue.DUPLICATE_COMPONENT);
            if (bundled.contains(item.test)) flag(findings,item.test,Issue.STANDALONE_OVERLAP);
        }
        findings.replaceAll((test,issues)->Set.copyOf(issues));
        return Map.copyOf(findings);
    }

    private static void inspectRevision(Component item, Map<UUID,Component> index, Map<UUID,UUID> selected,
                                        Map<UUID,Set<Issue>> findings) {
        if (!item.equals(index.get(item.revision))) throw new IllegalArgumentException("Unknown component revision");
        var previous=selected.putIfAbsent(item.test,item.revision);
        if (previous!=null && !previous.equals(item.revision)) flag(findings,item.test,Issue.REVISION_CONFLICT);
    }

    private static void flag(Map<UUID,Set<Issue>> findings, UUID test, Issue issue) {
        findings.computeIfAbsent(test,k->EnumSet.noneOf(Issue.class)).add(issue);
    }
}
