package com.labbuddy.catalog.mapper;

import com.labbuddy.catalog.domain.CatalogDraft;
import com.labbuddy.catalog.dto.DraftData;

public final class DraftMapper {
    private DraftMapper() {}

    public static CatalogDraft.Definition definition(DraftData.Definition input) {
        return new CatalogDraft.Definition(input.name(),input.department(),input.parameters().stream()
            .map(p->new CatalogDraft.Parameter(p.code(),p.label(),CatalogDraft.Kind.valueOf(p.kind()),
                p.unit()==null?null:new CatalogDraft.Unit(p.unit().code(),p.unit().label()),p.options(),
                p.ranges().stream().map(r->new CatalogDraft.Range(r.criteria(),r.display(),r.lower(),
                    r.includeLower(),r.upper(),r.includeUpper(),r.criticalReviewNote(),r.purpose(),
                    r.applicability()==null?null:new CatalogDraft.Applicability(r.applicability().sex(),
                        r.applicability().ageUnit(),r.applicability().minAge(),r.applicability().maxAge())))
                    .toList(),p.formula())).toList(),
            input.specimens().stream().map(s->new CatalogDraft.Specimen(s.material(),s.instructions(),s.container(),
                s.quantity(),s.quantityUnit())).toList(),
            input.turnaroundReviewNote(),input.timing()==null?null:new CatalogDraft.Timing(
                input.timing().startEvent(),input.timing().endEvent(),input.timing().minutes()),
            input.shortName(),input.reportLabel());
    }

    public static CatalogDraft.PriceList prices(DraftData.PriceList input) {
        return new CatalogDraft.PriceList(input.currency(),input.effectiveFrom(),input.effectiveUntil(),
            input.entries().stream().map(e->new CatalogDraft.Entry(e.definitionRevision(),e.amount())).toList());
    }
}
