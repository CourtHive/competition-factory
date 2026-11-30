<!-- part: reads -->

### Reads of moved catalogue entries return `undefined`

`fixtures.tieFormats` is removed, and so are the organisation members of `fixtures.policies`. In TypeScript a plain
read of one fails to compile against the 8.0.0 declarations. A read the compiler does not check fails silently: in
JavaScript, behind a cast such as `(fixtures as any)`, through a computed key, or along an optional chain (`?.`), it
returns `undefined`, and a list built from the object's keys has fewer entries. Nothing raises an error:

```js
import { fixtures } from 'competition-factory';

// 8.0.0: undefined, no error
const scoring = fixtures.policies?.POLICY_SCORING_USTA;
const college = fixtures.tieFormats?.COLLEGE_D3;

// 8.0.0: only POLICY_SANCTIONING_GENERIC; the organisation rulebooks are not in the factory
const rulebooks = Object.keys(fixtures.policies).filter((name) => name.startsWith('POLICY_SANCTIONING_'));
```

Import a moved entry from `@courthive/competition-catalogue`, and build a list such as the one above from the
catalogue's `policies` together with the factory's own. Search a codebase for `fixtures.policies`,
`fixtures.tieFormats` and `tieFormatConstants` before upgrading; each read of a moved name needs the catalogue. See
[named catalogue inputs](#named-catalogue-inputs) for the inputs that took a name in 7.x.

<!-- part: resources -->

### The resource catalogue

The named tie formats, the organisation policies, the ratings presets and the league competition format leave the
factory, as starting templates, for a separate package, `@courthive/competition-catalogue`, which versions independently (#6663). It holds plain data
and imports nothing from the engine:

```js
import {
  TEMPLATE_SCORING_USTA,
  TEMPLATE_SEEDING_ITF,
  ratingsPresets,
  resolveTieFormat,
  tieFormatConstants,
  tieFormats,
} from '@courthive/competition-catalogue';
```

| Removed from the factory                                                                                                                                                                                                                                                                                                                                                                         | In the catalogue package                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `fixtures.tieFormats` (19 named tie formats)                                                                                                                                                                                                                                                                                                                                                     | `tieFormats`; `resolveTieFormat(name)` returns a copy without `collectionId`s                     |
| `tieFormatConstants` (the 19 names)                                                                                                                                                                                                                                                                                                                                                              | `tieFormatConstants`                                                                              |
| the organisation members of `fixtures.policies`: ranking points (ATP, WTA, ITF), ratings presets, standings presets (FIBA, FIVB, JTT, MLS, Premier League, TOC, USTA League), `POLICY_SANCTIONING_ITF`, `POLICY_SANCTIONING_USTA`, `POLICY_SCORING_USTA`, `POLICY_SEEDING_ITF`, `POLICY_PROGRESSION_USTA`, the officiating evaluation policies and `POLICY_OFFICIATING_CONFLICT_OF_INTEREST_ITF` | each as a `TEMPLATE_` name (see [Template names](#template-names)), and all of them in `policies` |
| the ratings presets by name (`POLICY_RATINGS_*`)                                                                                                                                                                                                                                                                                                                                                 | `ratingsPresets`, keyed by `TEMPLATE_RATINGS_*`, each a bare ratings policy                       |
| `INTENNSE_STANDARD` (`fixtures.competitionFormats`, `competitionFormatConstants`)                                                                                                                                                                                                                                                                                                                | `competitionFormats`, `competitionFormatConstants`                                                |

The factory keeps every policy it falls back to and the provider-neutral presets in `fixtures.policies`
(`POLICY_SEEDING_DEFAULT`, `POLICY_SCORING_DEFAULT`, `POLICY_RATINGS_DEFAULT`, `POLICY_RATINGS_COMPETITION_FORM`,
`POLICY_SANCTIONING_GENERIC`, `POLICY_RANKING_POINTS_BASIC`, `POLICY_OFFICIATING_CONFLICT_OF_INTEREST` and the others),
`PICKLEBALL_STANDARD` and `TENNIS_STANDARD`.

### Template names

Every catalogue entry is a starting template modelled on a published source: copy one and own it. CourtHive does not
maintain the templates against their sources, and the bodies they are modelled on have not reviewed or endorsed them.
Each entry says so in `provenance` (`catalogueEntries[i].provenance`, and the exported `provenance` map by name):
`{ status: 'template', modelledOn, sourceDocument, maintainer: 'CourtHive', maintained: false, endorsed: false }`.
The statement is beside the entry, not in its definition, so attaching a template does not carry it onto a record.

So that an import line tells an engine default from a template, the catalogue's policies are named `TEMPLATE_*`, and
`POLICY_*` names only the factory's own defaults in `fixtures.policies`. The `policies`, `ratingsPresets` and
`entryVersions` keys use the same names. Tie format and competition format names are unchanged. The policy
definitions are unchanged: `policyName` and `pointsAuthority` hold what they held in 7.x.

| 7.x name                                      | 8.0.0 catalogue name                            |
| --------------------------------------------- | ----------------------------------------------- |
| `POLICY_OFFICIATING_CONFLICT_OF_INTEREST_ITF` | `TEMPLATE_OFFICIATING_CONFLICT_OF_INTEREST_ITF` |
| `POLICY_OFFICIATING_EVALUATION_CHAIR_UMPIRE`  | `TEMPLATE_OFFICIATING_EVALUATION_CHAIR_UMPIRE`  |
| `POLICY_OFFICIATING_EVALUATION_REFEREE`       | `TEMPLATE_OFFICIATING_EVALUATION_REFEREE`       |
| `POLICY_PROGRESSION_USTA`                     | `TEMPLATE_PROGRESSION_USTA`                     |
| `POLICY_RANKING_POINTS_ATP`                   | `TEMPLATE_RANKING_POINTS_ATP`                   |
| `POLICY_RANKING_POINTS_ITF_JUNIOR`            | `TEMPLATE_RANKING_POINTS_ITF_JUNIOR`            |
| `POLICY_RANKING_POINTS_ITF_JUNIOR_2025`       | `TEMPLATE_RANKING_POINTS_ITF_JUNIOR_2025`       |
| `POLICY_RANKING_POINTS_ITF_WTT`               | `TEMPLATE_RANKING_POINTS_ITF_WTT`               |
| `POLICY_RANKING_POINTS_WTA`                   | `TEMPLATE_RANKING_POINTS_WTA`                   |
| `POLICY_RATINGS_ELO_538_NBA`                  | `TEMPLATE_RATINGS_ELO_538_NBA`                  |
| `POLICY_RATINGS_ELO_538_NFL`                  | `TEMPLATE_RATINGS_ELO_538_NFL`                  |
| `POLICY_RATINGS_ELO_538_NHL`                  | `TEMPLATE_RATINGS_ELO_538_NHL`                  |
| `POLICY_RATINGS_ELO_538_TENNIS`               | `TEMPLATE_RATINGS_ELO_538_TENNIS`               |
| `POLICY_RATINGS_ELO_WELO_TENNIS`              | `TEMPLATE_RATINGS_ELO_WELO_TENNIS`              |
| `POLICY_RATINGS_ELO_WORLD_FOOTBALL`           | `TEMPLATE_RATINGS_ELO_WORLD_FOOTBALL`           |
| `POLICY_RATINGS_FIFA_SUM`                     | `TEMPLATE_RATINGS_FIFA_SUM`                     |
| `POLICY_RATINGS_FIFA_WOMEN`                   | `TEMPLATE_RATINGS_FIFA_WOMEN`                   |
| `POLICY_RATINGS_FIVB`                         | `TEMPLATE_RATINGS_FIVB`                         |
| `POLICY_RATINGS_WORLD_RUGBY`                  | `TEMPLATE_RATINGS_WORLD_RUGBY`                  |
| `POLICY_ROUND_ROBIN_TALLY_FIBA`               | `TEMPLATE_ROUND_ROBIN_TALLY_FIBA`               |
| `POLICY_ROUND_ROBIN_TALLY_FIVB`               | `TEMPLATE_ROUND_ROBIN_TALLY_FIVB`               |
| `POLICY_ROUND_ROBIN_TALLY_JTT`                | `TEMPLATE_ROUND_ROBIN_TALLY_JTT`                |
| `POLICY_ROUND_ROBIN_TALLY_MLS`                | `TEMPLATE_ROUND_ROBIN_TALLY_MLS`                |
| `POLICY_ROUND_ROBIN_TALLY_PREMIER_LEAGUE`     | `TEMPLATE_ROUND_ROBIN_TALLY_PREMIER_LEAGUE`     |
| `POLICY_ROUND_ROBIN_TALLY_TOC`                | `TEMPLATE_ROUND_ROBIN_TALLY_TOC`                |
| `POLICY_ROUND_ROBIN_TALLY_USTA_LEAGUE`        | `TEMPLATE_ROUND_ROBIN_TALLY_USTA_LEAGUE`        |
| `POLICY_SANCTIONING_ITF`                      | `TEMPLATE_SANCTIONING_ITF`                      |
| `POLICY_SANCTIONING_USTA`                     | `TEMPLATE_SANCTIONING_USTA`                     |
| `POLICY_SCORING_USTA`                         | `TEMPLATE_SCORING_USTA`                         |
| `POLICY_SEEDING_ITF`                          | `TEMPLATE_SEEDING_ITF`                          |
| —                                             | `TEMPLATE_RANKING_POINTS_CTS`                   |
| —                                             | `TEMPLATE_RANKING_POINTS_LTA`                   |
| —                                             | `TEMPLATE_RANKING_POINTS_TENNIS_AUSTRALIA`      |
| —                                             | `TEMPLATE_RANKING_POINTS_TENNIS_CANADA`         |
| —                                             | `TEMPLATE_RANKING_POINTS_TENNIS_EUROPE`         |
| —                                             | `TEMPLATE_RANKING_POINTS_USTA_JUNIOR_2025`      |
| —                                             | `TEMPLATE_RANKING_POINTS_USTA_JUNIOR_2026`      |

The last seven are new in the catalogue: federation ranking-points templates that 7.x did not publish.

`packages/competition-catalogue/scripts/rename-to-template.mjs` in the factory repository makes the rename across a
checkout's tracked files. It changes only these names, and skips changelogs and the migration pages (this one included),
and lists every name it found as a whole quoted string, since a string can be a label stored on a record that should
keep its 7.x name.

A stored `ratingsPolicyName` is a label, so a record that names a 7.x preset reads unchanged (see [Named catalogue
inputs](#named-catalogue-inputs)).

### Named catalogue inputs

The factory resolves no names: a caller passes the `tieFormat` or policy object. Each input that named a catalogue
entry in 7.x (deprecated there, with a one-time warning) is removed:

| Input                                                                                                 | 8.0.0 replacement                                           |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `addEvent` `event.tieFormatName`                                                                      | `event.tieFormat`, a `tieFormat` object                     |
| `generateDrawDefinition` `tieFormatName`, when the event holds no tieFormat of that name              | `tieFormat`                                                 |
| `generateEventsFromTieFormat` `tieFormatName`                                                         | `tieFormat`, now required                                   |
| a mocksEngine profile's `tieFormatName` (draw, event, league and season profiles)                     | the profile's `tieFormat`                                   |
| an `EventBuilder` `team(name)` or `tieFormat(name)` string                                            | `team(tieFormat)` or `tieFormat(tieFormat)` with the object |
| a `ratingsPolicy` preset name, in a `competitionFormat` or a competition policy's `dynamicFormRating` | the ratings policy object                                   |

A name passed where the object belongs is refused, not replaced by a default:

- `addEvent` refuses a TEAM event that has a `tieFormatName` and neither a `tieFormat` nor a `tieFormatId`, with
  `INVALID_VALUES`. A `tieFormatName` beside a `tieFormat` is stored as given, a label.
- `generateDrawDefinition` still selects, by `tieFormatName`, one of the tie formats the event holds (its
  `tieFormats[]`, then its `tieFormat`). A name the event does not hold is refused with `INVALID_VALUES`.
- `generateEventsFromTieFormat` without a `tieFormat` is refused with `INVALID_VALUES`.
- the mocksEngine refuses a profile carrying `tieFormatName` as an unknown key (`INVALID_VALUES`).
- a rating that reads a preset name is refused with `INVALID_VALUES`, naming it in `info` and `context.ratingsPolicy`.
  Attaching a `competitionFormat` or competition policy with a name stores it as given; nothing looks it up.

`hydrateCollections` applies to the default TEAM format, which the factory builds. A caller that passes a `tieFormat`
sets `category` and `gender` on its collections.

**Stored records read unchanged.** Every stored TEAM tie carries its full `tieFormat`, and a `tieFormatName` on a stored
record is a label: no reader consults a catalogue, so a record whose format the catalogue lacks reads, scores and
rates as before. A ratings preset that 7.51.0 stored by value (its full policy as `ratingsPolicy`, the name beside it as
`ratingsPolicyName`) rates without the catalogue. A record stored before that with only a preset name is read
unchanged; to rate it, attach the policy object (`modifyEvent` with the `competitionFormat`, or `attachPolicies` with
`allowReplacement`), or pass `ratingsPolicy` to `generateDynamicRatings`.

**For an application that offers named formats or policies** (a draw form that lists tie formats, a policy picker,
a demo or mock mode): read the entries from the catalogue package, or from the host that serves your providers'
approved formats and policies, and pass the chosen object. An application that derives a list from
`fixtures.policies` (every `POLICY_SANCTIONING_*`, for example) finds only the factory's own entries there; add the
catalogue's `policies` to the list where it should still offer them, under their `TEMPLATE_` names
(`TEMPLATE_SANCTIONING_*`).
