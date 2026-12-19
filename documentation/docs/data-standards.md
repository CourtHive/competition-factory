---
title: Data Standards
---

## The Importance of Standardization

**Data standards** are critical for the long-term viability, interoperability, and accessibility of sports competition data. The **Competition Factory** uses **CODES — Competition Open Data Exchange Standards**, CourtHive's canonical competition data model. CODES provides a document-based representation of tournament elements across sports.

### Why Data Standards Matter

**Long-Term Data Accessibility**: Tournament data represents significant historical and statistical value. Without standards, organizations risk losing access to their own data when:

- Software vendors go out of business
- Maintenance contracts expire
- Systems are upgraded with breaking changes
- Database platforms become obsolete

**Interoperability**: Standardized data enables:

- Integration between different tournament management systems
- Data exchange with governing bodies and ranking systems
- Aggregation of historical data across multiple platforms
- Third-party analysis and visualization tools

**Platform Independence**: Standards-based data removes dependency on:

- Specific database platforms (Oracle, SQL Server, MySQL, PostgreSQL)
- Database versions and licensing models
- Proprietary data formats
- Vendor-specific APIs

**Reproducibility**: Standardized tournament records enable:

- Complete reconstruction of tournament state at any point in time
- Verification of seeding, draw generation, and progression logic
- Audit trails for dispute resolution
- Historical analysis and statistical research

### Tennis Open Data Standards (TODS)

The **Competition Factory** began as an implementation of the **[Tennis Open Data Standards (TODS)](https://itftennis.atlassian.net/wiki/spaces/TODS/overview)**, an ITF-led initiative to create a vendor-independent, JSON-based document format for tennis competition data. TODS provided the foundational data model — tournaments, events, draws, matchUps, participants, scoring, venues, and scheduling — and the factory fully supports TODS-compliant documents.

### A note on the ITF and World Tennis {#world-tennis}

The International Tennis Federation **rebranded as World Tennis**: its trading name changed on
1 January 2026, with the new brand rolling out through summer 2026. It follows World Athletics,
World Aquatics and World Rugby in dropping an acronym-based identity.

Nothing in the factory's API changes because of this, deliberately:

|                                                                                     |                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEMPLATE_SEEDING_ITF`, `TEMPLATE_SANCTIONING_ITF`, `TEMPLATE_RANKING_POINTS_ITF_*` | **ITF kept** — a template is named for what it models. 8.0.0 changed only the prefix, `POLICY_` to `TEMPLATE_`, so that a catalogue template is not mistaken for an engine default                      |
| `ITF_JUNIOR`, `ITF_WHEELCHAIR` and peers                                            | **unchanged** — enum values                                                                                                                                                                             |
| `policyName: 'ITF SEEDING'`                                                         | **unchanged** — it is _data_. It is written into `appliedPolicies` on tournament records and consumers match attached policies on it, so changing the string would orphan every policy already attached |
| `governingBodyId: 'itf'`                                                            | **unchanged** — persisted on `SanctioningRecord`                                                                                                                                                        |
| `ITF W15`, `ITF M25`, `ITF J500`                                                    | **unchanged** — tournament level codes in active use                                                                                                                                                    |

Two things are easy to conflate and worth stating plainly:

- **"World Tennis Tour" is a circuit, not the organisation.** It predates the rebrand.
  `TEMPLATE_RANKING_POINTS_ITF_WTT` is about that circuit. "World Tennis" alone is the governing body.
- **TODS remains an ITF-published standard.** It was released under that name and is frozen at 0.8;
  the factory cites it as origin rather than as a live authority. See [CODES](#codes) below.

Documentation prose refers to the organisation as **World Tennis (formerly the ITF)** on first
mention, and to circuits, certifications and level codes by the names they actually carry.

### From TODS to CODES {#codes}

As the **Competition Factory** was deployed across more sports it was proven that the underlying data structures are not tennis-specific. The core concepts of participants, events, draws, matchUps, and scoring translate naturally across any sport that organizes bracket-based or round-robin competitions. The [matchUpFormat](/docs/codes/matchup-format) code capabilities were extended to support the scoring needs of almost all imaginable sports.

To reflect this cross-sport reality, the data model used by the Competition Factory is now called **CODES** — **Competition Open Data Exchange Standards**.

**CODES builds on TODS rather than replacing it.** Any valid TODS document is a valid CODES document. CODES extends the model with:

- Sport-agnostic terminology and conventions
- Broader applicability beyond racquet sports
- A governance model open to multiple sports federations

### Team identity and presentation decisions

CODES defines portable TEAM palettes and provider-authored default display roles. Tournament theme overrides
remain separate from team identity and inherit by role. See [Team Presentation in CODES](/docs/concepts/team-presentation)
for ownership, storage and rendering responsibilities.

### What CODES Provides

CODES provides a **JSON-based document format** that captures:

**Tournament Structure**:

- Tournament metadata (dates, location, categories)
- Events (singles, doubles, team competitions)
- Draw definitions and structures (elimination, round robin, compass)
- Venues and courts with scheduling capabilities

**Participants**:

- Individual persons with biographical and contact information
- Pair participants (doubles teams)
- Team participants with roster management
- Representative organizations and officials

**Competition Elements**:

- MatchUps with scheduling, scoring, and outcomes
- Entry management and seeding protocols
- Tie formats for team competitions
- Participant lineups and substitutions

**Temporal Data**:

- [Scale Items](./concepts/scaleItems.md) (rankings, ratings, seeding scales)
- [Time Items](./concepts/timeItems.md) (data with effective dates)
- [Extensions](./concepts/extensions.md) (custom data and metadata)

**Audit and Metadata**:

- Position actions and draw modifications
- Score history and point-by-point data
- Officials assignments and notes
- External references and media

### Benefits Over Legacy Systems

Traditional tournament management systems store data in **relational database schemas** that evolve over time, creating:

**Schema Fragmentation**: Each system version introduces schema changes, requiring:

- Complex migration scripts
- Business logic to handle multiple schema versions
- Stored procedures specific to database platforms
- Version-specific query patterns

**Vendor Dependency**: Database-centric architectures create reliance on:

- Specific database platform licenses
- Database administrator expertise
- Backup and recovery procedures tied to database vendors
- Export tools that may not preserve all relationships

**Integration Challenges**: Moving data between systems requires:

- Schema mapping and transformation
- Data type conversions
- Relationship reconstruction
- Manual validation and reconciliation

**CODES Eliminates These Problems**:

- **Single Document Format**: All tournament data in one JSON file
- **Self-Describing**: Schema embedded in document structure
- **Version Independent**: Documents readable by any CODES-compliant processor
- **Database Agnostic**: Store in filesystem, NoSQL, or relational databases
- **Human Readable**: JSON format accessible to developers and analysts

### Implementation in Competition Factory

The **Competition Factory** provides:

**Validation**: Ensuring tournament records conform to CODES specifications
**Transformation**: Converting legacy data to CODES format
**Generation**: Creating valid CODES documents from scratch
**Querying**: Extracting information from CODES documents efficiently
**Mutation**: Modifying tournament state while maintaining CODES compliance

All factory operations preserve CODES compliance, ensuring that tournament records remain portable, accessible, and standards-compliant throughout their lifecycle.

### The JSON Schema

`src/global/schema/tournament.schema.json` is the **third declaration of CODES**, after the TypeScript types and these docs. It is exercised by the test suite and published with the package at `competition-factory/schema/tournament.schema.json`, so a consumer that validates records reads the declaration the factory enforces rather than a copy.

Because it is a third declaration it can drift from the other two, and drift here is consequential in both directions: a closed definition turns a CODES field added to the types but not mirrored in the schema into a loud validation failure, while an open one hides it.

**Strictness is a stated convention, not an accident.** Of the 136 object definitions, **130 declare `additionalProperties: false`**. Six do not:

| definition              | why it is open                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `Extension`             | extensions carry caller-defined payloads by design                                                       |
| `Tournament`            | permissive pending the undeclared fields real records still carry                                        |
| `Venue`                 | as above                                                                                                 |
| `Organisation`          | as above                                                                                                 |
| `RoundRobinTallyPolicy` | deliberately extensible: the tally readers take members the stored policies do not show (its `$comment`) |
| `SideExitProvenance`    | a map keyed by feeder or side number; its values are typed through `additionalProperties`                |

Closing the three record-shaped definitions is **blocked rather than declined**: measured against the TODS fixtures, making them strict fails most of them and exposes undeclared fields carried by real records — `venueIds`, `deleted`, `Venue.parentOrganisation`, `Organisation.createdAt` / `updatedAt`, and others. Each needs a decision about whether it belongs in CODES before the definition can be closed around it.

A producer writing CODES records should treat `additionalProperties: false` as the expected case and not rely on the open definitions staying open.

**A closed definition is only loud if something validates the record that carries the field.** Until October 2026 the schema tests validated only records that held no exits, so `MatchUp.sideExitProvenance` and `PositionAssignment.byeFromPropagation`, which the engine writes on the first double exit, were missing from the schema without a failure. Twelve closed definitions lacked typed fields. Three tests now hold the declarations together:

- every field a closed definition's TypeScript type declares is listed in the schema, unless it is never stored (`Side.participant` is hydrated, `MatchUpSchedule.endDate` is a timeItem), and that exception is named in the test with its reason;
- a record holding exit provenance and a propagated BYE validates;
- a record written by one public method per newly declared field, sent as an `executionQueue` payload the way a client sends it, validates.

If you validate stored records against your own copy of the schema, update it to the published one. A validator that rejects a field the published schema declares rejects valid records.

### Stored optional keys

An optional attribute that has no value is left out of the stored record; it is not stored holding `undefined`.
Earlier releases could write such a key. 8.5.0 stops doing so in the first two places below, and the release after it in
the rest:

- generated draws and events: for example `structure.matchUpFormat` and `structureAbbreviation`,
  `drawDefinition.matchUpType` and `processCodes`, and `event.category`, `gender` and `tieFormat`;
- a matchUp's `winningSide`, `score` and `lineUp` where a BYE or a team with no line-up is placed;
- a cleared or reset result: `winningSide`, `matchUpFormat` and `sideExitProvenance` are removed;
- the stored sides of a TEAM matchUp: `lineUp`, `drawPosition`, `displaySideNumber` and `sideNumber`;
- the tiebreak scores of a set parsed from a score string, for a set that had no tiebreak. A tiebreak score of zero is
  kept.

The record means the same either way, and a record that has been through JSON is unaffected, because JSON drops such
keys. Code that reads a record held in memory should test for a value (`matchUp.winningSide`,
`side.lineUp?.length`, `value !== undefined`). A check for the key itself (`'winningSide' in matchUp`,
`Object.keys`, `hasOwnProperty`) or a comparison that counts keys now gives a different answer for these attributes.

## Related Documentation

- **[Introduction](./introduction.mdx)** - Overview of Competition Factory architecture
- **[Time Capsule](./time-capsule.md)** - CODES as immutable historical records
- **[Scale Items](./concepts/scaleItems.md)** - Rankings and ratings in CODES
- **[Time Items](./concepts/timeItems.md)** - Temporal data management
- **[Extensions](./concepts/extensions.md)** - Custom data and metadata
