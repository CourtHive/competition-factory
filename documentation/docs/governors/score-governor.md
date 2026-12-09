---
title: Score Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`inferServeSide`](/docs/implementation/scoring/inferServeSide) and [`validateTieFormat`](/docs/implementation/validation/validateTieFormat). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0).

:::

```ts
import { scoreGovernor, tools } from 'competition-factory';
```

:::warning Positional functions moved to tools in 8.0.0

`addPoint`, `calculateMatchStatistics`, `calculatePointsTo`, `getEpisodes`, `getScore`, `getScoreboard`, `getWinner`,
`isComplete`, `pointParser`, `toStatObjects`, `validateMatchUpScore` and `validateSetScore` take positional arguments,
so they left the score governor and the engines in 8.0.0: call them on `tools.scoring` with the same arguments. The
governor's `parseMatchUpFormat` and `stringifyMatchUpFormat` aliases are `tools.formats.parse` and
`tools.formats.stringify`. An engine call to any of these names returns `ERR_METHOD_REMOVED`. See
[stateless functions move to tools](/docs/migration-8.0.0#stateless-functions-move-to-tools).

:::

:::info Also on tools

These scoreGovernor queries read no tournament state, so each is also on `tools`, the same function, called with the same params object: `tools.scoring.analyzeScore`, `tools.scoring.analyzeSet`, `tools.scoring.checkScoreHasValue`, `tools.scoring.checkSetIsComplete`, `tools.scoring.getMaxSetScore`, `tools.scoring.getSetComplement`, `tools.scoring.getTiebreakComplement`, `tools.scoring.keyValueScore`, `tools.scoring.repairScore`, `tools.scoring.retainScoreForFormat`, `tools.scoring.validateScore`, `tools.formats.validateTieFormat`. In 8.0.0, call the MCP and point-by-point validators through `tools.scoring.mcpValidator` and `tools.scoring.pbpValidator`. For other migrations, see [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject). The governor's `parseScoreString` is not among them: `tools.scoring.parseScoreString` is a positional reader whose default answers as the governor's does.

:::

The **scoreGovernor** is a collection of scoring related tools that provide analysis/validation or generate values.

Lightweight independent/reusable components such as scoring dialogs can make use of the **scoreGovernor** without having to import any Competition Factory engines.

The scoreGovernor also re-exports the `ScoringEngine` class for point-by-point scoring — see [ScoringEngine Methods](#scoringengine-methods) at the end of this page. The standalone point-by-point functions (`addPoint`, `getScore`, …) are on `tools.scoring`.

---

## addPoint

Adds a single point to a scoring matchUp. Part of the live scoring history tracking system. On `tools.scoring` in
8.0.0 (positional arguments; the score governor and the engines no longer carry it).

```ts
// a scoring matchUp, e.g. a ScoringEngine's state
const scoringMatchUp = new scoreGovernor.ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' }).getState();

const updatedMatchUp = tools.scoring.addPoint(
  scoringMatchUp, // scoring matchUp; not changed (8.0.0): a new matchUp is returned
  { winningSide: 1 }, // AddPointOptions: `winner` (0 | 1) or `winningSide` (1 | 2), plus optional server and metadata
  { pointMultipliers: [] }, // optional config - { pointMultipliers }
);
```

**Purpose:** Track point-by-point scoring progression for detailed analytics.

Use the return value: from 8.0.0 the matchUp given is not changed (in 7.x the point was written onto it). A point added
after the matchUp is `COMPLETED` is ignored, not refused: an unchanged matchUp is returned. See [ScoringEngine addPoint](../scoring-engine/scoring-engine-api.md#addpoint)
for the full `AddPointOptions`.

---

## analyzeSet

```ts
const {
  expectTiebreakSet,
  expectTimedSet,
  hasTiebreakCondition,
  isCompletedSet,
  isDecidingSet,
  isTiebreakSet,
  isValidSet,
  isValidSetNumber,
  isValidSetOutcome,
  setFormat,
  sideGameScores,
  sideGameScoresCount,
  sidePointScores,
  sidePointScoresCount,
  sideTiebreakScores,
  sideTiebreakScoresCount,
  winningSide,
} = scoreGovernor.analyzeSet({
  matchUpScoringFormat: tools.formats.parse('SET3-S:6/TB7'), // the parsed matchUpFormat
  setObject: { setNumber: 1, side1Score: 6, side2Score: 4, winningSide: 1 },
});
```

---

## analyzeScore

Checks that a score is consistent with a stated outcome: each set is legal under the format, and the
`winningSide` agrees with the sets won. Returns `{ valid }`.

```ts
const { valid } = scoreGovernor.analyzeScore({
  // required - score object with sets
  score: {
    sets: [
      { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 4, winningSide: 1 },
    ],
  },
  matchUpFormat: 'SET3-S:6/TB7', // optional - sets are checked against the format when provided
  winningSide: 1, // optional - 1 or 2; the side the outcome declares the winner
  matchUpStatus: COMPLETED, // optional - e.g. RETIRED, DEFAULTED, WALKOVER accept a winner without a decided score
  // existingMatchUpStatus — optional - used when matchUpStatus is not provided
});
```

`valid` is `false` when a decided score is given without a `winningSide`, or with the wrong one: the
sets `6-3 6-4` (side 1 winning both) under `SET3-S:6/TB7` are valid with `winningSide: 1` and invalid
with `winningSide: 2` or none.

---

## calculatePointsTo

How many points each side still needs, at the current score.

**Takes positional arguments**, not a params object — it predates the destructured convention. In 8.0.0 it is on
`tools.scoring` alone: the score governor no longer exports it, and an engine call (`engine.calculatePointsTo({…})`)
returns `ERR_METHOD_REMOVED`.

```ts
import { tools } from 'competition-factory';

const formatStructure = tools.formats.parse('SET3-S:6/TB7');
const scoring = new scoreGovernor.ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });
scoring.addPoint({ winner: 0 });

const needed = tools.scoring.calculatePointsTo(
  scoring.getState(), // ScoringEngine.getState() — reads `matchUp.score.sets`
  formatStructure,
  'standard', // 'standard' | 'tiebreakOnly' | 'matchTiebreak' | 'timed'
  formatStructure.setFormat,
  0, // server: 0 | 1 | undefined
);
```

Returns **`PointsToDecoration | undefined`** — a published type, so a consumer should import it
rather than redeclare the shape:

```ts
import type { PointsToDecoration } from 'competition-factory';
```

| field           | meaning                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `pointsToGame`  | `[number, number]` — minimum points each side needs to win the current game |
| `pointsToSet`   | `[number, number]` — minimum points each side needs to win the current set  |
| `pointsToMatch` | `[number, number]` — minimum points each side needs to win the match        |
| `gamesToSet`    | `[number, number]` — games each side needs to win the current set           |
| `isBreakpoint`  | `boolean` — the receiver is one point from winning the game                 |

"Minimum" assumes the side wins every subsequent point.

`undefined` is returned for a **timed** set and when `activeSetFormat` is absent — neither has a
point structure to count against. That is a legitimate answer, not a failure.

**Most callers do not need this function directly.** `ScoringEngine.getEpisodes()` already runs it
per point and exposes the result as `episode.needed` — see
[getEpisodes](#getepisodes-and-episodeneeded) below.

---

## inferServeSide

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`; use `tools.scoring.inferServeSide`. The full reference has moved to [`inferServeSide`](/docs/implementation/scoring/inferServeSide).

## getEpisodes and EpisodeNeeded

`ScoringEngine.getEpisodes()` returns one `Episode` per point, enriched with game, set and match
context. **`episode.needed` is `calculatePointsTo`'s output**, computed per point:

```ts
const engine = new scoreGovernor.ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });
engine.addPoint({ winner: 0 });

const episodes = engine.getEpisodes();
episodes[0].needed; // { pointsToGame, pointsToSet, pointsToMatch, gamesToSet }
```

`Episode`, `EpisodeNeeded` and `EpisodePoint` are all published types. **This is the contract a
points-to visualization should build against** — a renderer plotting "points needed to win the set"
is plotting `episode.needed.pointsToSet`.

---

## checkScoreHasValue

Checks if a score object contains any actual scoring data.

```ts
const hasValue = scoreGovernor.checkScoreHasValue({
  score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] }, // required - score object to check
});
```

**Returns:** `true` if score contains sets with values, `false` otherwise.

**Purpose:** Determine if a matchUp has been scored.

---

## checkSetIsComplete

```ts
const isComplete = scoreGovernor.checkSetIsComplete({
  set: { side1Score: 7, side2Score: 6, side1TiebreakScore: 7, side2TiebreakScore: 4 }, // required
  matchUpFormat: 'SET3-S:6/TB7', // or matchUpScoringFormat - the parsed format
  ignoreTiebreak: false, // optional - boolean
  isDecidingSet: false, // optional - boolean
  isTiebreakSet: false, // optional - boolean
});
```

A set decided by its tiebreak with no points recorded is complete: `7-6` under `S:6/TB7`, `13-12`
under `S:6/TB7@12`. The games are the one score a tiebreak produces, and the record accepts them
alone (`TIEBREAK_POINTS_NOT_RECORDED`). `6-6` is a tiebreak still being played and is not complete.
A `0-0` pair in the tiebreak-point fields reads as no points. Points on one side only, or a pair the
set winner did not win, leave the set incomplete.

---

## generateScoreString

```ts
const sets = [
  {
    side1Score: 6,
    side2Score: 7,
    side1TiebreakScore: 3,
    side2TiebreakScore: 7,
    winningSide: 2,
  },
  {
    side1Score: 7,
    side2Score: 6,
    side1TiebreakScore: 14,
    side2TiebreakScore: 12,
    winningSide: 1,
  },
  { side1Score: 3 },
];
const scoreString = scoreGovernor.generateScoreString({
  sets, // CODES sets object
  winningSide: 2, // optional - 1 or 2
  reversed: false, // optional - reverse the score
  winnerFirst: true, // optional - boolean - tranform sets so that winningSide is first (on left)
  matchUpStatus: RETIRED, // optional - used to annotate scoreString
  addOutcomeString: true, // optional - tranform matchUpStatus into outcomeString appended to scoreString
  autoComplete: true, // optional - complete missing set score
});
```

---

## getMaxSetScore

Returns the largest games score a side can legally reach under a set format, or `undefined` where
the format has no ceiling. Written for score-entry interfaces, which need to refuse a value that
cannot become a legal score as it is typed.

```ts
const maxScore = scoreGovernor.getMaxSetScore({
  opponentScore: 3, // optional - tightens the ceiling where the format has a tiebreak
  tiebreakAt: 6, // optional - games at which a tiebreak is played
  // tiebreakTo — optional - target of a tiebreak-only set
  setTo: 6, // games required to win the set
  // winBy — optional - game margin where there is no tiebreak; defaults to 2
  timed: false, // optional - boolean; a timed set
});
```

| set format               | call                                            | result      |
| ------------------------ | ----------------------------------------------- | ----------- |
| `S:6/TB7`                | `{ setTo: 6, tiebreakAt: 6 }`                   | `7`         |
| `S:6/TB7`, opponent on 3 | `{ setTo: 6, tiebreakAt: 6, opponentScore: 3 }` | `6`         |
| `S:6/TB7@5`              | `{ setTo: 6, tiebreakAt: 5 }`                   | `6`         |
| `S:6NOAD`                | `{ setTo: 6 }`                                  | `undefined` |
| `S:6WB1`                 | `{ setTo: 6, winBy: 1 }`                        | `6`         |
| `S:6` (advantage set)    | `{ setTo: 6 }`                                  | `undefined` |
| `S:TB10` (tiebreak-only) | `{ tiebreakTo: 10 }`                            | `undefined` |
| timed set                | `{ timed: true }`                               | `undefined` |

**`undefined` is an answer, not an error.** An advantage set, a tiebreak-only set and a timed set
can each run past any number, so an interface that assumes a maximum will refuse legitimate scores.

---

## getSetComplement

Returns complementary sideScore given a `lowValue`, `tieBreakAt` and `setTo` details.

```ts
const [side1Score, side2Score] = scoreGovernor.getSetComplement({
  tiebreakAt: 6,
  lowValue: 3,
  isSide1: true,
  setTo: 6,
});
// [3, 6]
```

---

## getTiebreakComplement

Returns complementary sideScore given a `lowValue`, `tieBreakNoAd` and `tiebreakTo` details.

```ts
const [side1Score, side2Score] = scoreGovernor.getTiebreakComplement({
  tiebreakNoAd: false, // boolean whether tiebreak is "no advantage"
  tiebreakTo: 7,
  lowValue: 5,
  isSide1: true,
});
// [5, 7]
```

---

## generateTieMatchUpScore

Returns string representation of current tieMatchUp score.

```ts
// a TEAM matchUp, from a TEAM event added to the loaded tournament
const { tournamentRecord: record } = tournamentEngine.getTournament();
mocksEngine.modifyTournamentRecord({
  tournamentRecord: record,
  eventProfiles: [{ eventType: TEAM, drawProfiles: [{ drawSize: 2 }] }],
});
tournamentEngine.setState(record);
const [teamMatchUp] = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } }).matchUps;

const { scoreStringSide1, scoreStringSide2, set, winningSide } = scoreGovernor.generateTieMatchUpScore({
  matchUp: teamMatchUp, // must have { matchUpType: 'TEAM' }
  separator: '-', // optional - defaults to '-'
});
```

---

## isValidMatchUpFormat

Returns boolean indicating whether matchUpFormat code is valid. Factory 8.0 retires the `scoreGovernor` placement: use
`tools.formats.isValidMatchUpFormat` with the same params object. The engine method stays, carried by `matchUpGovernor`
and `queryGovernor`, and the standalone `matchUpEngine` keeps it. See the
[reference](/docs/implementation/validation/isValidMatchUpFormat).

```ts
const valid = tools.formats.isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' });
```

---

## keyValueScore

Utility for generating score strings based on key entry. Please see `keyValueScore.test.js` in the source for more detail.

The outcome keys (`OUTCOMEKEYS` in `keyValueConstants`) set the returned `matchUpStatus`:

| Key | Marker | `matchUpStatus`                       | Needs a score |
| --- | ------ | ------------------------------------- | ------------- |
| `r` | `RET`  | `RETIRED` (`DEFAULTED` with no score) | no            |
| `d` | `DEF`  | `DEFAULTED`                           | no            |
| `w` | `WO`   | `WALKOVER`                            | no            |
| `a` | `ABN`  | `ABANDONED`                           | no            |
| `s` | `SUS`  | `SUSPENDED`                           | yes           |
| `i` | `INT`  | `IN_PROGRESS`                         | yes           |

`i` marks a match that was interrupted and is still in progress. A backspace removes the marker and its status.

---

## parseScoreString

Produces CODES sets objects.

```ts
const sets = scoreGovernor.parseScoreString({ scoreString: '1-6 1-6' });

/*
console.log(sets)
[
  ({
    side1Score: 1,
    side2Score: 6,
    side1TiebreakScore: undefined,
    side2TiebreakScore: undefined,
    winningSide: 2,
    setNumber: 1,
  },
  {
    side1Score: 1,
    side2Score: 6,
    side1TiebreakScore: undefined,
    side2TiebreakScore: undefined,
    winningSide: 2,
    setNumber: 2,
  })
];
*/
```

---

## parseMatchUpFormat

Removed from the score governor in 8.0.0. Use `tools.formats.parse`, the same function: it takes the code as a
positional argument and returns `undefined` for an invalid code.

```ts
const format = tools.formats.parse('SET3-S:6/TB7'); // required - format code string
```

---

## repairScore

The **ingestion** fallback for a score a results feed recorded impossibly. Never use it for a live
entry: a person entering a score is held to it.

```ts
const { score, warnings } = scoreGovernor.repairScore({
  matchUpFormat: 'SET3-S:6/TB7', // required - the format the score is played to
  // required - { sets }; here a 7-6(10-7) no tiebreak to seven can end on
  score: {
    sets: [
      { setNumber: 1, side1Score: 7, side2Score: 6, side1TiebreakScore: 10, side2TiebreakScore: 7, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 3, winningSide: 1 },
    ],
  },
});
// score.sets[0] keeps 7-6 without the points; warnings: [{ code: 'INVALID_TIEBREAK_POINTS_DROPPED', setNumbers: [1] }]
```

It makes one repair. A set whose games are a tiebreak result (`7-6` under `@6`) but whose tiebreak
points no tiebreak can end on (`7-6(10-7)` with a tiebreak to seven) loses those points and keeps
`7-6`. A `7-6` with no points is a recordable set, so this keeps everything the feed knew for certain:
who won the set, and that it went to a tiebreak.

Anything else is returned untouched, for `setMatchUpStatus` to refuse. Each repaired set is named in a
warning, `{ code: 'INVALID_TIEBREAK_POINTS_DROPPED', setNumbers }` (`scoreWarningConstants`). The
caller then writes the returned score as usual.

---

## retainScoreForFormat

Returns which of the sets already entered survive a change of `matchUpFormat`, and which do not.
It lets a scoring interface keep the work a format change did not touch instead of clearing the
whole score.

```ts
const { sets, discarded, reason, unchanged } = scoreGovernor.retainScoreForFormat({
  previousMatchUpFormat: 'SET3-S:6/TB7', // optional - the format being moved FROM; pass it whenever it is known
  matchUpFormat: 'SET3-S:4/TB7', // the format being moved TO
  sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }], // the sets entered so far, in set order
});
```

| attribute   | value                                                                         |
| ----------- | ----------------------------------------------------------------------------- |
| `sets`      | the sets that survive, in order and untouched                                 |
| `discarded` | the sets that do not, so a caller can say what is being lost                  |
| `reason`    | why the first discarded set failed; present only when something was discarded |
| `unchanged` | `true` when nothing was discarded                                             |

The rule is applied to each set in order:

1. A set past the new format's set count is discarded.
2. A set whose format at that position has not changed is kept as it is, finished or part-entered.
3. Any other set is kept only if it is a complete, legal set under the new format.

Everything after the first discarded set is discarded with it. A set is kept or dropped whole, and
nothing is ever rescaled: a 10-8 match tiebreak that becomes a `TB7` is discarded, not rewritten.

```ts
const sets = [
  { setNumber: 1, side1Score: 6, side2Score: 3 },
  { setNumber: 2, side1Score: 4, side2Score: 6 },
  { setNumber: 3, side1Score: 2, side2Score: 1 }, // part-entered
];

scoreGovernor.retainScoreForFormat({
  previousMatchUpFormat: 'SET3-S:6/TB7',
  matchUpFormat: 'SET3-S:6NOAD/TB7-F:TB10',
  sets,
});
// {
//   sets: [ set 1, set 2 ],
//   discarded: [ set 3 ],
//   reason: 'Tiebreak-only set winner must reach at least 10, got 2',
//   unchanged: false,
// }
```

Without `previousMatchUpFormat` rule 2 cannot apply, so every part-entered set is discarded.

It does not decide whether to warn, ask or proceed; that is the caller's.

---

## reverseScore

Reverses the perspective of a score (swaps side1 and side2).

```ts
const { reversedScore } = scoreGovernor.reverseScore({
  score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 }] }, // required - score object to reverse
  setTBlast: false, // optional - passed to the generated score strings
});
// reversedScore: { sets, scoreStringSide1, scoreStringSide2 }
```

**Purpose:** Display score from opponent's perspective.

---

## stringifyMatchUpFormat

Removed from the score governor in 8.0.0. Use `tools.formats.stringify`, the same function: it takes the object as a
positional argument and returns `undefined` when it is not an object.

```ts
const format = tools.formats.parse('SET3-S:6/TB7');
const code = tools.formats.stringify(format); // required - parsed format object
```

---

## validateScore

Validates a complete score object against a matchUpFormat.

```ts
const { valid, warnings, error, info } = scoreGovernor.validateScore({
  // required - score object to validate
  score: {
    sets: [
      { setNumber: 1, side1Score: 7, side2Score: 6, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 4, winningSide: 1 },
    ],
  },
  matchUpFormat: 'SET3-S:6/TB7', // format to validate against; required whenever any set holds a value
  matchUpStatus: COMPLETED, // optional - the status the score is recorded with (e.g. COMPLETED, RETIRED)
  winningSide: 1, // optional - 1 or 2; must agree with the winner the score calculates
});
// valid: true, warnings: [{ code: 'TIEBREAK_POINTS_NOT_RECORDED', setNumbers: [1] }]
```

**Purpose:** Comprehensive score validation for data integrity.

**Returns:** `{ valid: true }`, or `{ valid: true, warnings }` (below), when the score is accepted;
otherwise `{ error, info }`, where `info` names the reason. The refusals include:

- `INVALID_MATCHUP_STATUS` when `matchUpStatus` is given and is not a known matchUpStatus.
- `MISSING_MATCHUP_FORMAT` when any set holds a value and no `matchUpFormat` is given: a score cannot be
  checked without a format. A score with no set values is valid without one.
- `INVALID_VALUES` for a malformed set (non-numeric scores, a score on one side only, duplicate
  `setNumber`s, a `winningSide` other than 1 or 2).
- `INVALID_SCORE` when the score does not fit the format, its sets are not ones the format can finish,
  or `winningSide` does not match the calculated winner.

A valid score can carry `warnings`. A set decided by its tiebreak and recorded on games alone (`7-6`
with no tiebreak points) is valid, and is named in `{ code: 'TIEBREAK_POINTS_NOT_RECORDED',
setNumbers }`. A tiebreak-only set (a match tiebreak) recorded as `1-0` in its GAME fields with no
points is valid too: it is the marker of a set won with its points unrecorded. A `1-0` in the
tiebreak-point fields is points, and is refused unless the tiebreak is played to one (`TB1`).

---

## validateSetScore

Validates a single set score against matchUpFormat rules. Returns `{ isValid: boolean, error?: string }`. On
`tools.scoring` in 8.0.0 (positional arguments; the score governor and the engines no longer carry it).

Supports all matchUpFormat variations including:

- Standard formats (SET3-S:6/TB7)
- Tiebreak-only sets (SET1-S:TB10, SET3-S:TB7)
- Pro sets (SET1-S:8/TB7)
- Short sets (SET3-S:4/TB7)
- NOAD formats (SET3-S:6NOAD/TB7NOAD)

```ts
const set = {
  side1Score: 7,
  side2Score: 6,
  side1TiebreakScore: 7,
  side2TiebreakScore: 5,
};

const { isValid, error } = tools.scoring.validateSetScore(
  set,
  'SET3-S:6/TB7', // matchUpFormat
  false, // isDecidingSet, optional - whether this is the final set
  false, // allowIncomplete, optional - allow incomplete scores (for RETIRED/DEFAULTED)
);
```

**Tiebreak-only set example:**

```ts
const set = { side1Score: 11, side2Score: 13 };
const { isValid } = tools.scoring.validateSetScore(set, 'SET1-S:TB10');
// isValid: true - TB10 set with valid win-by-2 score
```

A `7-6` with no tiebreak points is valid, and so is one whose tiebreak-point fields both read `0`:
a `0-0` pair is no points, the same empty default `setMatchUpStatus` drops before recording the
set. Any other impossible pair (`0-3`, `7-7`, or points the set winner did not win)
is refused.

---

## validateMatchUpScore

Validates all sets in a matchUp score against matchUpFormat rules. Returns `{ isValid: boolean, error?: string }`. On
`tools.scoring` in 8.0.0 (positional arguments; the score governor and the engines no longer carry it).

Automatically handles:

- Multiple set validation
- Final set format variations
- Irregular endings (RETIRED, WALKOVER, DEFAULTED)

```ts
const sets = [
  { side1Score: 6, side2Score: 4 },
  { side1Score: 3, side2Score: 6 },
  { side1Score: 7, side2Score: 5 },
];

const { isValid, error } = tools.scoring.validateMatchUpScore(
  sets,
  'SET3-S:6/TB7', // matchUpFormat
  'COMPLETED', // matchUpStatus, optional - allows incomplete scores for RETIRED/DEFAULTED
);
```

An unknown `matchUpStatus` returns `{ isValid: false, error }`.

**Best-of-3 TB10 example:**

```ts
const sets = [
  { side1Score: 11, side2Score: 13 },
  { side1Score: 12, side2Score: 10 },
];

const { isValid } = tools.scoring.validateMatchUpScore(sets, 'SET3-S:TB10');
// isValid: true - both TB10 sets have valid win-by-2 scores
```

---

## validateTieFormat

Use [`tools.formats.validateTieFormat`](/docs/implementation/validation/validateTieFormat) with the same params object in 8.0.0. The former governor export is removed.

## ScoringEngine Methods

The following methods are available on `ScoringEngine` instances, not as standalone `scoreGovernor` exports. The `ScoringEngine` class is re-exported from the scoreGovernor for convenience.

```ts
import { scoreGovernor } from 'competition-factory';
const { ScoringEngine } = scoreGovernor;

const engine = new ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });
```

Instance methods include:

- `addGame({ winner })` — add a completed game to score history; `winner` is `0` (side 1) or `1` (side 2)
- `addSet({ side1Score, side2Score, side1TiebreakScore, side2TiebreakScore, winningSide })` — add a completed set to score history
- `undo(count)` — undo the last scoring action, or the last `count` actions
- `redo(count)` — redo the last undone scoring action, or the last `count`
