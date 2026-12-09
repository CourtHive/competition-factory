---
title: matchUpFormat grammar specification
---

A matchUpFormat code is a string that describes how a matchUp is scored. This page states the rules a second
implementation has to reproduce without reading the TypeScript: which strings are codes, what `parse` returns for
each, what `stringify` writes, and which well-formed codes are refused for a new format. It is the grammar the
[scoring engine specification](/docs/scoring-engine/scoring-engine-spec) § 3 resolves; what a code _means_ for
scoring is stated there, not here. The [matchUpFormat codes](/docs/codes/matchup-format) page is the guide to
writing codes; where the two differ, this page is the rule.

The [overtime and extra-time extension](./overtime/index.md) has its own short pages for repeated overtime,
exact extra-time halves, finite ceilings, golden goals, silver goals and shootout handoffs. Overtime codes the scoring
engine scores are valid for tournament use (§ 9).

First version, 2026-10-25, written from the parser's rules (`parse` refuses what `isValid` refuses, since 2026-10-02;
the refusals for new use, since 2026-10-18), the existing tests (`parseIsStrict.test.ts`, `matchUpFormatCode.test.ts`,
`crossSportFormats.test.ts`) and probes of factory `dev`. The four questions that draft left open were decided
on 2026-10-25; each rule now stands in its section, and § 8 keeps the record. The kernel
cases (`src/tests/testHarness/kernel/cases/grammar.json`, operations `kernel.format.parse@1`,
`kernel.format.stringify@1`, `kernel.format.canonical@1` and `kernel.format.isValid@1`) hold every rule below that a
case can show.

## 1. The three questions

| question                          | answer                                         | where it is asked                                           |
| --------------------------------- | ---------------------------------------------- | ----------------------------------------------------------- |
| **well-formed**: is it a code?    | `parse(code)` returns an object, not undefined | a stored format is read: scoring, timing, replay            |
| **valid for new use**             | `isValidMatchUpFormat({ matchUpFormat })`      | a format is set on a matchUp, structure, draw or collection |
| **canonical**: how is it written? | `stringify(parse(code))`                       | a format is written back                                    |

A valid code is well-formed; a well-formed code may not be valid (§ 6). Every well-formed code has exactly one
canonical spelling, and `parse` and `stringify` are inverse on it: `stringify(parse(c)) === c` for every canonical
`c`, and for every well-formed `c`, `stringify(parse(c))` is `c` with its equivalent spellings (§ 4) rewritten.

**Overtime extension (2026-11-03):** § 9 adds readable overtime syntax. ScoringEngine now supports the
defined timed subset, including phase-aware records and replay. Tournament new use opened 2026-11-04 for exactly
that subset (§ 9). The existing rules below apply to codes without `-O:`.

## 2. Lexical rules

1. **A code is a non-empty string.** Any other value, and `''`, is not a code.
2. **Nothing surrounds it.** A leading or trailing space, a newline, or any text after the last section
   (`SET3-S:6/TB7;DROP`) makes the string not a code. There is no trimming.
3. **Letters are upper case.** Roots, section keys, `NOAD`, `WB`, `TB`, `TN`, `C`, `D`, `DP`, `P`, `G`, `O`, `T`, `X`
   and `A` are upper case: `set3-S:6/TB7` and `SET3-S:6NoAD/TB7` are not codes.
4. **A number is a positive decimal integer** with no sign, no leading zero, no fraction and no exponent, and at most
   2⁵³ − 1: `0`, `06`, `6.0`, `6.5`, `1e1` and `9007199254740993` are not numbers. Every count, number of games,
   points, minutes, outs, margin and deuce count in a code is one.
5. **Sections are separated by `-`** and no section is empty: `SET3-S:6/TB7-`, `SET3--S:6/TB7` and `SET3-S:` are not
   codes.

## 3. Structure

A code is either the **simplified timed form** or a **match code**.

### 3.1 The simplified timed form

```text
T{minutes}[P|G][/TB{n}][@{modifier}]
```

A single timed segment, best of one: `T10`, `T10P`, `T20/TB7`, `T10P/TB1@RALLY`. The timed segment's rules are those
of a timed set (§ 3.4); its `G` is an equivalent spelling (§ 4).

### 3.2 The match code

```text
{root}{count}[X][A][{matchMods}]-S:{set}[-S{ordinal}:{set}]…[-G:{game}][-F:{set}][-M:T{minutes}]
```

1. **The head.** A root, a count (a number, rule 2.4), then the match modifiers in this order: `X` (exactly), `A`
   (aggregate), then any other upper-case letters, each kept in order as an unknown match modifier
   (`SET3Z-S:6/TB7`, `SET3ZQ-S:6/TB7`). `SET3AX`, `SET3ZX` and `SET3XX` are not codes.
2. **The roots** are `SET`, `HAL`, `QTR`, `PER`, `INN`, `RND`, `FRM`, `MAP` and `MAT`. No other root is a code.
3. **The sections** follow the head in the order `S`, numbered overrides, `G`, `F`, `M`. `S` is required; each of the others is optional
   and appears at most once. A section out of order (`SET3-S:6/TB7-F:TB10-G:3C`, `SET3-M:T90-S:6/TB7`), a repeated
   section, or any other key (`-Q:1`) makes the string not a code. A `-G:TN` out of order drops away as an
   equivalent spelling (§ 4) before the order is read.
4. **Exactly.** `X` makes every one of `count` segments played (`exactly: count`); without it the match is best of
   `count` (`bestOf: count`). `SET1X` is `SET1` (§ 4). **`X` is allowed on every root and every kind of segment**
   (since 2026-10-25): `SET3X-S:6/TB7`, `SET3X-S:T10`, `SET2X-S:TB10` and `INN3X-S:6/TB7` are codes. The `SET` root
   used to require a timed segment.
5. **The final segment** (`-F:`) is allowed only when `count` is more than 1: `SET1-S:6/TB7-F:TB10` is not a code. A
   final segment identical to the set segment is an equivalent spelling (§ 4). Which set it governs is the scoring
   specification's § 3.2.
6. **A combined total** (`P…`, § 3.4) is allowed only as the `-S:` segment of `SET1`, with no `X`, `A`, match
   modifier, `-G:`, `-F:` or `-M:`; never as `-F:`.

**Numbered sets.** An odd best-of-`N` tennis match (`SET`, N ≥ 3) can override a regulation set by position. Write `-S2:` through `-SN:` directly after the default `-S:`, once per position in increasing order. Each value is a complete segment. Every segment in the match must decide a winner. Supported segments are standard sets, tiebreak-only sets and timed sets that count games or points and specify a local tiebreak. Match-wide game rules apply. Match clocks, overtime, match modifiers and segment modifiers are outside this grammar.

For example, `SET3-S:6/TB7-S2:T20/TB7-F:TB10` plays standard tennis, a twenty-minute second set, then a match tiebreak if needed. In `SET3-S:T20P/TB1-S2:6/TB7-F:TB1`, the first set counts individual points for twenty minutes. A tie at expiry triggers one deciding point for that set. A split after the standard second set triggers a separate one-point match tiebreak. The parsed object stores intermediate overrides in the optional one-based map `numberedSetFormats`. Stringification omits overrides identical to the default. An override of the final ordinal serializes as `-F:`. Both spellings can appear together only when their rules agree.

### 3.3 Game and match sections

- **`-G:`**: `TN[{d}D]` (a traditional game, its d-th deuce decided by the next point) or `{n}C[{d}D]` (the first to
  win n points in a row). `TN0D`, `0C` and `3C0D` are not codes. `-G:TN` with no deuce count is the default game and
  an equivalent spelling of no `-G:` section (§ 4); `-G:TN3D` is not the default.
- **`-M:`**: `T{minutes}`, a match clock.

### 3.4 Segments

A segment (`-S:` or `-F:`) is exactly one kind, recognised by how it starts, in this order:

| kind           | written                                     | starts with   |
| -------------- | ------------------------------------------- | ------------- |
| shootout       | `SO{rounds}`, `-F:` only                    | `SO`          |
| combined total | `P{n}`, `P{n}DP`, `P{n}WB{m}` with m ≥ 2    | `P`           |
| tiebreak-only  | `TB{n}[NOAD][@{modifier}]`                  | `TB`          |
| outs           | `O{n}`                                      | `O`           |
| timed          | `T{minutes}[P\|G][/TB{n}][@{modifier}]`     | `T`, not `TB` |
| standard       | `{setTo}[NOAD][WB{w}][/TB{n}[NOAD]][@{at}]` | a digit       |

1. **Standard.** `NOAD` comes before `WB` (`6NOADWB1`, never `6WB1NOAD`). `WB{w}` is allowed only without a tiebreak.
   `@{at}` is allowed only with a tiebreak and is a number, the game count at which the tiebreak is played
   (`6/TB7@5`, `6/TB7@12`); a modifier name there is not a code (`6/TB7@RALLY`). The tiebreak may carry `NOAD`
   (`6/TB10NOAD`), a non-standard extension; a second tiebreak (`6/TB7/TB7`) is not a code.
2. **Tiebreak-only.** A tiebreak played as the whole set. `@` here introduces a modifier, never a number: `TB10@7` is
   not a code. `NOAD` is written before the modifier (`TB11NOAD@RALLY`); `TB11@RALLYNOAD` is not a code.
3. **Timed.** `P` builds points, `G` (the default, § 4) games. The tiebreak played when the segment ends level carries
   no `NOAD` (`T10/TB7NOAD` is not a code). `NOAD` in a timed modifier is not a code (`T10@RALLYNOAD`).
4. **A modifier** is the text after `@` on a tiebreak-only or timed segment: **one or more upper-case letters**, not
   containing `NOAD`. `TB11@rally`, `T10@rally`, `TB11@R_1` and `TB11@RALLY2` are not codes.
   `RALLY` is the one modifier with a meaning (every rally scores); any other upper-case name is kept and not scored
   (`TB11@SIDEOUT`; scoring specification § 3.4).
5. **Shootout.** `SO{rounds}`, a shootout of that many rounds, is only ever the final segment, and only after a
   level finite overtime of an aggregate (`SET2XA-S:T45P-O:2X/T15P-F:SO5`). As `-S:`, as an overtime period, with no
   `-O:` (`SET2XA-S:T45P-F:SO5`), or after a best-of or non-aggregate match it is not a code (a match
   that goes straight to penalties is recorded as `decidedIn: 'EXTERNAL'` until a decider without overtime is
   stamped like one with it). It is entered as its final tally, never by point or game: the tally is never level,
   above `rounds` it is sudden death, won by one (`7-6` in five rounds; never `7-5`), and within `rounds` it ends
   once one side cannot catch up (`3-0` in five rounds; never `4-0`). Its goals are not part of the aggregate. Like
   overtime, it is valid for new use where the overtime before it is (§ 9). `F:TB1` is unchanged: a one-point decider, not a
   shootout.

## 4. Equivalent spellings

These say the same thing as their canonical form and are well-formed; `stringify` writes the canonical form.

| equivalent spelling                                                   | canonical                                                              |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| a redundant `@{at}` equal to `setTo`                                  | `S:6/TB7@6` → `S:6/TB7`                                                |
| an explicit `WB2` (the default margin, no tiebreak)                   | `S:5WB2` → `S:5`                                                       |
| `X` on a count of 1                                                   | `SET1X-S:T10` → `SET1-S:T10`; `SET1XA` → `SET1A`                       |
| a final segment identical to the set segment, once both are rewritten | `SET3-S:6-F:6` → `SET3-S:6`; `SET3-S:6/TB7-F:6/TB7@6` → `SET3-S:6/TB7` |
| a timed segment's `G`                                                 | `T10G` → `T10`; `S:T20G/TB7` → `S:T20/TB7`                             |
| a `-G:TN` section with no deuce count, the default game               | `SET3-S:6/TB7-G:TN` → `SET3-S:6/TB7`                                   |

`X` on a count of 1 is an equivalent spelling only when no other match modifier follows it: `SET1XZ` is not a code.
Nothing else is an equivalent spelling. A string that is not canonical once these are rewritten is not a code: that
is how leading zeros, sections out of order and modifiers out of order are refused (rule 2.4, § 3.2), and how the
three lenient readings below stay closed.

**Closed lenient readings** (since 2026-10-02). Each was once read as `SET3-S:6/TB7` and printed canonically; each is
now not a code: a trailing space (`"SET3-S:6/TB7 "`), an empty final section (`SET3-S:6/TB7-F:`) and a tiebreak with no
number (`SET3-S:6/TB`, `SET3-S:6/TB7-F:6/TB`).

**An equivalent spelling parses to its canonical form's object** (since 2026-10-25): `parse('SET3-S:6-F:6')` has no
`finalSetFormat`, `parse('T10G')` no `based`, and `parse('SET3-S:6/TB7-G:TN')` no `gameFormat`. Two codes that say
the same thing read the same.

## 5. What parse returns

`parse` returns undefined for a string that is not a code, and otherwise this object. A field marked _only when_ is
absent, never `false`, `null` or empty, when the condition does not hold.

| field               | value                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `bestOf`            | `count`, unless `X` with a count above 1; `1` for the simplified form                                                                       |
| `exactly`           | `count`, only when `X` with a count above 1                                                                                                 |
| `setFormat`         | the `-S:` segment (below)                                                                                                                   |
| `finalSetFormat`    | the `-F:` segment, only when one is written and it is not the set segment                                                                   |
| `gameFormat`        | only when a `-G:` other than the default is written: `{ type: 'TRADITIONAL', deuceAfter }` or `{ type: 'CONSECUTIVE', count, deuceAfter? }` |
| `matchUpConstraint` | only when `-M:` is written: `{ timed: true, minutes }`                                                                                      |
| `matchRoot`         | the root, only when it is not `SET`                                                                                                         |
| `aggregate`         | `true`, only when `A` is written                                                                                                            |
| `matchMods`         | the unknown match modifiers as an array of one-letter strings, only when there are any                                                      |
| `simplified`        | `true`, only for the simplified timed form                                                                                                  |

A segment:

| kind           | object                                                                                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| standard       | `{ setTo, NoAD?: true, tiebreakFormat: { tiebreakTo, NoAD?: true }, tiebreakAt }` with a tiebreak, `tiebreakAt` being `setTo` when no `@` is written; `{ setTo, NoAD?: true, noTiebreak: true, winBy? }` without one, `winBy` only when it is not 2 |
| tiebreak-only  | `{ tiebreakSet: { tiebreakTo, NoAD?: true, modifier? } }`                                                                                                                                                                                           |
| outs           | `{ outs }`                                                                                                                                                                                                                                          |
| timed          | `{ timed: true, minutes, based?: 'P', tiebreakFormat?: { tiebreakTo }, modifier? }`                                                                                                                                                                 |
| combined total | `{ combinedPointTotal, tieResolution: 'ALLOW' }`, `'DECIDING_POINT'` for `DP`, or `'WIN_BY_MARGIN'` with `winningMargin` for `WB{m}`                                                                                                                |

## 6. Valid for new use

`isValidMatchUpFormat` is false for anything that is not well-formed, and for these kinds of well-formed code that are
refused for a new format and still read where they are stored (scoring specification § 16, decisions 19 and 22;
since 2026-10-18 and 2026-11-03):

1. **A tiebreak below S − 1.** A standard segment, `-S:` or `-F:`, whose tiebreak is played at fewer than `setTo − 1`
   games: `SET3-S:4/TB7@2` and `SET3-S:6/TB7@4` are refused; `SET3-S:4/TB7@3`, `SET3-S:6/TB7@5` and
   `SET5-S:6/TB7-F:6/TB7@12` are valid.
2. **An aggregate of standard sets.** With `A`, a standard `-S:` segment, or a standard `-F:` segment when the code
   has no `X` (with `X` the final segment is the decider, set N + 1, which is not summed): `SET3A-S:6/TB7` and
   `SET3A-S:T10-F:6` are refused; `SET3XA-S:T10-F:6` is valid.
3. **An even implicit best-of count**. Best of N needs an odd N: `SET2-S:6/TB7`, `SET6-S:6/TB7` and
   `SET2-S:6/TB7-F:TB10` are refused. Use `X` for exactly N segments (`SET2X-S:6/TB7` may finish level), `A` for
   aggregate scoring, or `SET3-S:6/TB7-F:TB10` for two sets plus a deciding match tiebreak.
   `validateMatchUpFormat` returns the explanation.
4. **An overtime the scoring engine does not score** (`-O:`, § 9): with a match clock (`-M:`), an untimed or
   tiebreak-bearing regulation or period, or a standard-set or tiebreak-bearing timed decider. The supported overtime
   codes (`QTR4XA-S:T12P-O:3/T5P`, `PER3XA-S:T20P-O:1SD/T5P`) are valid for new use.

A stored code of any of these kinds parses and scores as it always did; only setting it is refused
(`UNRECOGNIZED_MATCHUP_FORMAT`).

## 7. What stringify writes

`stringify` is specified on the objects `parse` returns: for each it writes the canonical code (§ 1). It writes the
sections in the order `S`, numbered overrides, `G`, `F`, `M`, omits a final segment identical to the set segment, a final segment on a
count of 1 and the default game (`TRADITIONAL` with no `deuceAfter`), writes `winBy` only when it is not 2,
`tiebreakAt` only when it is not `setTo`, `based` only when it is `P`, and the head as root, count, `X` (only for a count above 1), `A`, then the match modifiers. With its second
argument, `preserveRedundant`, it also writes a `tiebreakAt` equal to `setTo`. A `tiebreakAt` is written only with a
tiebreak (`{ setTo: 6, noTiebreak: true, tiebreakAt: 5 }` is `S:6`), and a tiebreak with no target (`tiebreakTo` of 0
or absent) is no tiebreak.

On other objects it never writes a string `parse` refuses. It returns undefined for a value that is not an object, an
object with neither `bestOf` nor `exactly` or with no `setFormat`, a game format it cannot write, a modifier that is
not upper-case letters (a tiebreak modifier `'2'` would be written `6/TB7@2`, which reads back as a tiebreak at two
games), and a combined total anywhere § 3.2 rule 6 does not allow it. Beyond those, its result on
an object `parse` could not have returned is not specified.

## 8. Decisions

The first draft left four questions open; each was decided on 2026-10-25. The kernel cases that pin them carry the
date in their notes.

1. **`-G:TN` is an equivalent spelling of no `-G:` section** (§ 3.3, § 4). It was a second canonical spelling of the
   default game, parsed with `gameFormat: { type: 'TRADITIONAL' }`.
2. **An equivalent spelling parses to its canonical form's object** (§ 4, § 5). `SET3-S:6-F:6` kept the redundant
   `finalSetFormat`, and `T10G` kept `based: 'G'`.
3. **A modifier is upper-case letters** (§ 3.4 rule 4). `TB11@rally`, `T10@rally` and `TB11@R_1` were well-formed and
   valid for new use; the engine switches rally scoring on only for `RALLY`, so `@rally` scored side-out, the same
   silent reinterpretation the closed `@RALLYNOAD` reading had.
4. **`X` is allowed on every root and every kind of segment** (§ 3.2 rule 4). `SET3X-S:6/TB7` was not a code while
   `INN3X-S:6/TB7` was; the scoring specification § 3.4 reads both alike, and the scoring conformance cases for the
   `SET`-root cells (`timedSegments`, `tiebreakSets`) hold that they score as their siblings on other roots do.

Measured against the factory's own formats: no fixture, test or harvested code uses a bare `-G:TN` or a modifier
that is not upper-case letters; the codes that newly parse (`SET3X-S:6/TB7`, `SET4X-S:6`, `SET2X-S:TB10`,
`SET3XA-S:O3`, `SET7XA-S:TB11`) were each written by a test or a page expecting them to. No corpus scenario's
content moved; three `SET3-S:6-F:6` scoring scenarios are filed under the cell their format now reads as.

**Measured in production 2026-10-25** (read-only, every tournament record: 49,936 tournaments, 715,482 stored
`matchUpFormat` values, 106 distinct codes, from events, draws, structures, matchUps and tieFormat collections). Every
one of the 106 parses, and none reads differently under these decisions: the same parse object, canonical form and
validity before and after. No stored code uses `-G:TN`, a modifier that is not upper-case letters, `X` on a `SET`-root
standard set, or a final segment identical to the set segment. Four stored codes are equivalent spellings (a redundant
`@{at}`: `SET3-S:4/TB7@4-F:TB10`, 1,137 values in 33 tournaments, and three rarer ones), and four are refused for new
use and read where stored (§ 6: `SET1-S:10/TB7@8`, `SET1-S:11/TB7@8`, `SET1-S:12/TB7@8` and `SET3A-S:6/TB7-F:TB10`,
seven values in four tournaments).

## 9. Overtime extension

Conditional overtime repetition was adopted on 2026-11-03, and opened to tournament use on 2026-11-04. Parsing,
canonical serialization and the supported ScoringEngine subset are implemented. `isValidMatchUpFormat` accepts for
new use **exactly** the overtime codes the scoring engine scores, asking the same format resolution, so tournament
validation and scoring cannot disagree: timed aggregate regulation, timed overtime periods without a segment-local
tiebreak, and a decider (`-F:`) that is a tiebreak-only segment, a shootout (§ 3.4 rule 5) or a timed segment without
a tiebreak. Refused for new use while they still read: a match clock with overtime (`-M:`),
an untimed or tiebreak-bearing regulation or period, and a standard-set or tiebreak-bearing timed decider. The legacy
public point mutator still refuses O. Repeating blocks (`O:2B2/T5P`) are deferred with no syntax reserved, so a
grouping suffix is not a code. See [scoring specification § 9.8](/docs/scoring-engine/scoring-engine-spec#98-declared-overtime-scoringengine-integration).

```text
{root}{count}[X][A][{matchMods}]-S:{set}[-S{ordinal}:{set}]…[-G:{game}][-O:{limit}[X][SD]/{set}][-F:{set}][-M:T{minutes}]
```

- `O` is a new section key, distinct from an outs segment such as `S:O3`. Section order is S, G, O, F, M;
  every section appears at most once. O requires aggregate regulation (`A`).
- The limit is a positive safe integer (§ 2.4), or `U` for unlimited. The finite limit counts overtime
  periods only, excluding regulation and the final decider.
- Without `X`, compare aggregate totals at each overtime period end and finish when unequal. With `X`,
  play exactly that many overtime periods before comparing totals. `UX` is invalid.
- `SD` means sudden death: finish when a scoring event breaks the aggregate tie. `XSD` is invalid because
  mandatory completion conflicts with sudden death. The order is count, X if present, SD if present.
- The first slash separates the policy from the existing segment grammar; a segment can itself contain a
  slash (`O:1/T5P/TB1`). Combined-total `P…` segments are not allowed as aggregate overtime. Other segment
  spellings can be read; the combinations valid for new use are those named at the top of this section.
- At a finite ceiling, a tied aggregate enters the declared F fallback, or finishes level when F is absent.
  U with F is invalid because the fallback is unreachable. With O present, a one-period aggregate may have
  F, and F identical to S is retained: the fallback after overtime is meaningful. Without O, existing F
  rules and canonicalization are unchanged.

| Example                       | ScoringEngine progression                                             |
| ----------------------------- | --------------------------------------------------------------------- |
| `QTR4XA-S:T12P-O:3/T5P`       | Up to three additional five-minute periods                            |
| `QTR4XA-S:T12P-O:U/T5P`       | Repeat five-minute periods while tied                                 |
| `HAL2XA-S:T45P-O:2X/T15P`     | Exactly two additional fifteen-minute periods before comparing totals |
| `PER3XA-S:T20P-O:1SD/T5P`     | One five-minute sudden-death period                                   |
| `PER3XA-S:T20P-O:3/T5P-F:TB1` | Up to three overtime periods, then a final decider if still tied      |

`parse` adds `overtimeFormat` only when O is present:

```ts
{
  count: 3, // positive integer, or 'unlimited'
  setFormat: { timed: true, minutes: 5, based: 'P' }
  // exactly: true      only when X is present
  // suddenDeath: true  only when SD is present
}
```

Segment equivalences apply inside O, including `T5G` → `T5`, `5WB2` → `5`, and `6/TB7@6` → `6/TB7`.
The serializer writes O before F and M. It never drops an overtime policy to produce a regulation-only code.
The supported timed subset has overtime accumulation, phase-aware records, final-decider indexing and replay.
Tournament new-use and legacy scoring activation remain separate. Match-clock precedence is still unresolved.
