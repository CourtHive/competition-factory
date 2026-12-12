---
name: matchup-format-codes
description: Parse, stringify and validate competition-factory matchUpFormat codes (such as SET3-S:6/TB7, SET3-S:TB11@RALLY, T20, HAL2A-S:T45) with tools.formats, and read or set the format a matchUp, structure, draw or event uses. Use when reading, building, checking or explaining a scoring format for tennis, padel, pickleball, squash, badminton, timed or aggregate formats and other segmented sports, or when a score or format is refused with UNRECOGNIZED_MATCHUP_FORMAT.
---

# matchUpFormat codes

A matchUpFormat code is the scoring structure of a matchUp as a compact string: `SET3-S:6/TB7` is best of three sets,
sets to six games, a tiebreak to seven at six all. The factory stores codes, validates them before a format is set,
and scores every result against the matchUp's effective code.

## Grammar at a glance

```text
{ROOT}{count}[X][A]-S:{setSpec}[-S{n}:{setSpec}]…[-G:{gameSpec}][-F:{setSpec}][-M:{matchConstraint}]
```

| Code                             | Meaning                                               |
| -------------------------------- | ----------------------------------------------------- |
| `SET3-S:6/TB7`                   | Best of 3 sets to 6, tiebreak to 7 at 6-6             |
| `SET3-S:6/TB7-F:TB10`            | As above, a match tiebreak to 10 as the final set     |
| `SET3-S:4/TB5@3`                 | Short sets to 4, tiebreak to 5 at 3-3                 |
| `SET3-S:6NOAD/TB7`               | No-advantage games                                    |
| `SET3-S:6/TB7-G:TN3D`            | Traditional games, decisive point at the third deuce  |
| `SET3-S:TB11`                    | Best of 3 games to 11, win by 2 (side-out pickleball) |
| `SET5-S:TB21@RALLY-F:TB15@RALLY` | Rally scoring to 21, final game to 15                 |
| `T20`                            | One 20-minute timed set (games counted)               |
| `SET7XA-S:T10P`                  | Exactly 7 timed sets of 10 minutes, points, aggregate |
| `HAL2A-S:T45`                    | Two 45-minute halves, aggregate                       |

`X` means exactly N segments rather than best of N; `A` means aggregate scoring across segments. Roots other than
`SET` (`HAL`, `QTR`, `PER`, `RND`, `FRM`, `MAP`, `INN`) cover timed and segmented sports. The full rules are in the
[grammar specification](https://courthive.github.io/competition-factory/docs/codes/matchup-format-grammar).

## parse, stringify and validate

All three live on `tools.formats`, also importable on their own from `competition-factory/tools/formats`.

```ts
import assert from 'node:assert/strict';
import { tools } from 'competition-factory';

const parsed = tools.formats.parse('SET3-S:6/TB7-F:TB10');
assert.equal(parsed?.bestOf, 3);
assert.equal(parsed?.setFormat?.setTo, 6);
assert.equal(parsed?.setFormat?.tiebreakFormat?.tiebreakTo, 7);
assert.equal(parsed?.finalSetFormat?.tiebreakSet?.tiebreakTo, 10); // a tiebreak-only set

// stringify is the inverse; build a code from parts
const pickleball = tools.formats.stringify({
  bestOf: 3,
  setFormat: { tiebreakSet: { tiebreakTo: 11, modifier: 'RALLY' } },
});
assert.equal(pickleball, 'SET3-S:TB11@RALLY');

// a code that does not parse returns undefined: never a guess
assert.equal(tools.formats.parse('not a format'), undefined);
```

```ts
import assert from 'node:assert/strict';
import { parse, isValidMatchUpFormat, validateMatchUpFormat } from 'competition-factory/tools/formats';

assert.equal(isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' }), true);

// well-formed but refused for a new format: an even best-of count is ambiguous
assert.equal(isValidMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' }), false);
const verdict = validateMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' });
assert.equal(verdict.valid, false);
assert.match(String(verdict.info), /SET2X/); // the explanation names the fix

// a stored code that is refused for new use still parses, so old records keep scoring
assert.equal(isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB4@4' }), false);
assert.equal(parse('SET3-S:6/TB4@4')?.setFormat?.tiebreakAt, 4);
```

`isValidMatchUpFormat` answers "may this be set as a new format?"; `parse` answers "can a stored code be read?". Use the
first to validate input and the second to read records.

## The format a matchUp uses

A format can be set on an event, a draw, a structure or a single matchUp. The engine resolves a matchUp's effective
format from the bottom up, and refuses an invalid code with `UNRECOGNIZED_MATCHUP_FORMAT` and an `info` that explains.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });

const refused = tournamentEngine.setMatchUpFormat({ drawId, matchUpFormat: 'SET2-S:6/TB7' });
assert.ok('error' in refused); // results are unions: narrow before reading error
assert.equal(refused.error?.code, 'ERR_UNRECOGNIZED_MATCHUP_FORMAT');

assert.ok(tournamentEngine.setMatchUpFormat({ drawId, matchUpFormat: 'SET1-S:8/TB7' }).success);

const { matchUps = [] } = tournamentEngine.allTournamentMatchUps();
const { matchUpFormat } = tournamentEngine.getMatchUpFormat({ drawId, matchUpId: matchUps[0].matchUpId });
assert.equal(matchUpFormat, 'SET1-S:8/TB7');
```

Scores are validated against the effective format: a set the format cannot produce is refused with `INVALID_SCORE`, and
a score with no resolvable format with `MISSING_MATCHUP_FORMAT`. See the
[scoring skill](../scoring-and-exits/SKILL.md).

## Named presets

`fixtures.matchUpFormats` holds common codes by name (`FORMAT_STANDARD`, `FORMAT_SHORT_SETS`, `FORMAT_FAST4`,
`FORMAT_PRO_SET` and others), so a UI can offer them without hard-coding strings:

```ts
import assert from 'node:assert/strict';
import { fixtures, tools } from 'competition-factory';

const { FORMAT_STANDARD } = fixtures.matchUpFormats;
assert.equal(FORMAT_STANDARD, 'SET3-S:6/TB7');
assert.ok(
  Object.values(fixtures.matchUpFormats).every((code) =>
    typeof code === 'string' ? tools.formats.parse(code) !== undefined : true,
  ),
);
```

## Further reading

- [matchUpFormat codes, with a cross-sport reference](https://courthive.github.io/competition-factory/docs/codes/matchup-format)
- [Grammar specification](https://courthive.github.io/competition-factory/docs/codes/matchup-format-grammar)
- [tools.formats API](https://courthive.github.io/competition-factory/docs/governors/matchup-format-governor)
- [How tieFormat, matchUpFormat and competitionFormat relate](https://courthive.github.io/competition-factory/docs/concepts/formats)
