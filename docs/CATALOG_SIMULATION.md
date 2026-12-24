# Private catalog simulations

[ADR-33](ADR-33.md) approves this engineering work. The existing private editor now stores optional structured metadata and compiles formulas against the new immutable revision within the save transaction. No simulation endpoint, execution against patient data, approval or automatic interpretation is available. Inputs come from one server-scoped definition or schedule. Tests use synthetic fixtures.

The private staging adapter compares two exact saved rates from one organization, item revision and currency. Legacy uncategorized test proposals use synthetic category and eligibility inputs. V31 categorized proposals use stored parent, category and eligibility only. The branch window must fit the parent and be explicitly eligible. The result shows both amounts and whether the event falls in the override window. It never chooses a billable rate. V30 pins ordered profile and package members to clinical draft revisions. The staging repository loads test identities from the organization archive before checking conflicts. Profiles do not become billable items.

## Arithmetic grammar

[FormulaPlan](../backend/src/main/java/com/labbuddy/catalog/domain/FormulaPlan.java) compiles one snapshot identified by organization and definition revision. Each parameter has a unique code and revision ID. Numeric and calculated parameters must declare a unit. The explicit scalar marker is `1`. Text and qualitative parameters cannot participate in arithmetic. The simulation kind TEXT represents descriptive content only. It does not alter the existing DESCRIPTIVE transport contract.

```text
expression = product { ("+" | "-") product }
product    = atom { ("*" | "/") atom }
atom       = number | "[" code "]" | "-" atom | "(" expression ")"
number     = digits [ "." digits ]
code       = [A-Z0-9_-]{1,24}
```

Expressions use the version identifier `draft-arithmetic-v1`. Brackets distinguish hyphens in codes from subtraction. Only decimal literals and the listed operators are accepted. No exponent notation, calls, comparisons, implicit unit conversion, function registry, scripts or interpolation. Addition and subtraction require identical unit tokens. A scalar can multiply a quantity. Division by a scalar preserves the numerator unit. Division of matching units yields a scalar. Other compound units are unsupported. Declared output units must match inferred units.

Compilation binds references to parameter revisions, rejects missing or repeated definitions and orders the graph without recursive dependency evaluation. Simulation requires the same scope and explicit input value revisions. It rejects duplicate and calculated inputs, unresolved dependencies and unit conflicts. Arithmetic is exact with BigDecimal. Division by zero, non-terminating decimal division and excessive precision fail the entire simulation. Do not interpret failure as zero. Successful results retain the definition scope, grammar, inputs and output revisions in memory only. A future server adapter must validate the origin and current revision of each input and persist the exact configuration and input provenance before any operational use.

Engineering resource limits for the prototype are 256 parameters, 1,024 characters per expression, 128 parser work units (atoms and operations) and 24 nesting levels. Each input, literal and intermediate is limited to 64 significant digits and scale from −64 to 64. These are safeguards, not clinically validated decimal rules. Do not silently round or truncate.

## Structural checks

[DraftBands](../backend/src/main/java/com/labbuddy/catalog/domain/DraftBands.java) receives one explicit organization, definition, parameter, applicability revision and unit. It compares proposed numeric intervals in boundary order. At an equal endpoint, two inclusions overlap, two exclusions leave a gap and one inclusion joins the bands. A nested band cannot hide the outer interval's coverage. The output gives witnesses for conflicts, not all pair combinations. It assumes no coverage outside the supplied bands, performs no patient matching and never interprets a criteria note.

[RateTimeline](../backend/src/main/java/com/labbuddy/catalog/domain/RateTimeline.java) inspects one exact key consisting of organization, customer or corporate category and ID, test or package and revision, and currency. Inputs are one proposed timeline, not the complete revision archive. Branch windows require the exact eligible parent and must fit within its period. Intervals include their start and exclude their end. Check duplicates, overlaps and missing base coverage at the supplied event. The caller supplies eligible branches by parent version. The checker does not calculate amounts, select a winner, define category priority or check tax or payment obligations.

## Profile and package composition

[DraftComposition](../backend/src/main/java/com/labbuddy/catalog/domain/DraftComposition.java) compares exact test revisions in a supplied tenant archive. A profile groups results for presentation. Only package components participate in commercial overlap checks. A package and a standalone test sharing an item, or two packages sharing it, yield explicit findings. Repeated components and inconsistent revisions are reported independently. Empty, repeated or foreign groups and unknown or rebound test revisions are rejected.

This structural check does not validate clinical compatibility, select a rate, remove duplicates, allocate charges or publish a group. The caller still needs a trusted immutable revision projection and approved overlap handling.

## Remaining gates

The server must establish tenant membership, permission and evidence provenance before connecting any adapter. Clinical review, evaluation of patient data, active tests, live pricing and publishing remain unavailable. Track the [engine, laboratory and release evidence](PHASE_5_APPROVALS.md) separately. Revalidate supported behavior whenever the grammar, units, interval semantics or category rules change.
