---
title: Projecting When MatchUps Finish
sidebar_label: Finish Projection
---

## Overview

`projectMatchUpsFinish` estimates how close each matchUp in a collection is to its end, from its score alone. For each matchUp still to finish it returns:

- the points and minutes expected to be left, with a range;
- the chance it ends in the set in play;
- how complete it is;
- the chance each side wins.

It also returns the order in which the matchUps are expected to finish.

It is a pure query: it reads only the matchUps it is given (and, when an engine supplies it, the tournament record's timing policies), and the same matchUps always give the same result.

```ts
const { projections, order } = engine.projectMatchUpsFinish({
  matchUps, // required - hydrated matchUps; completed ones are left out
  now: '2026-12-26T15:00:00Z', // optional - an ISO string or epoch milliseconds; adds expectedEnd and measures elapsed time
  assumptions: {
    serverPointWin: 0.62, // optional - the chance a player wins a point on their own serve
    averageMinutes: 90, // optional - overrides every matchUp's average minutes
  },
});
```

Without an engine, import it from its own subpath. It loads only the projection, about 15 KB gzipped, and reads
nothing but the matchUps you pass:

```ts
import { projectMatchUpsFinish } from 'competition-factory/tools/projection';

const { projections, order } = projectMatchUpsFinish({ matchUps, now: Date.now() });
```

Called this way, a matchUp's average minutes come from `assumptions.averageMinutes`, else the matchUp's own
`schedule.averageMinutes`, else the factory default. An engine call can also read the tournament's timing policies.

## The model

Play is counted in points. Games, tiebreaks, match tiebreaks, no-ad games, consecutive-point games and tiebreak-only (race) sets all reduce to points, read from the parsed `matchUpFormat`.

- **Serve.** A player wins a point on their own serve with probability `serverPointWin`, 0.62 by default: a hold of about 0.78.
- **Equal players.** Both sides are treated as equal. The model estimates how long play has left, not who is better.
- **Who serves next.** This can't be read from a scoreline, so every projection is averaged over both possibilities once, at the start. From there, service is carried from game to game and set to set.
- **Tiebreaks.** Tiebreak and race points go to either side at even odds.
- **Exact, not sampled.** The expected points left, their spread, the fewest points that could end the matchUp and each side's chance of winning come from an exact calculation over the format's states. Nothing is simulated.

A point score on the matchUp (`score.side1PointScore`, `score.side2PointScore`) or on the set in play refines the estimate, and the projection's `basis` becomes `points`. Without one it is `games`.

### Minutes

The model converts points into minutes:

- Minutes per point are the matchUp's average minutes divided by the expected points of the format from 0-0.
- The average comes from `assumptions.averageMinutes`, else the matchUp's `schedule.averageMinutes`, else the record's timing policies (`getMatchUpFormatTiming`), else 90.
- Once a matchUp has a start time (`schedule.startTime` with `now`) or a measured duration (`schedule.milliseconds`), that rate is blended with the matchUp's own pace so far. The blend gives the matchUp's own pace more weight the more points have been played.

### Progress can go down

`fractionComplete` is points played ÷ (points played + expected points left). When a match lengthens, it falls. For example, best of three at 6-3 5-5 is less complete than at 6-3 4-2, and a match drops down the `order` when the trailing side levels the second set.

With a deciding match tiebreak the effect reverses. A match tiebreak is short, so a match going into one can rank above one at 6-3 4-2.

### Formats

| Format                                                            | Projection                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| Standard sets, advantage or no-ad, a tiebreak at any score        | The point model                                                     |
| Tiebreak-only sets, match tiebreaks, rally scoring                | Races of points                                                     |
| `exactly` N sets                                                  | Every set is played                                                 |
| Consecutive-point games                                           | The point model with that game rule                                 |
| Timed segments                                                    | `basis: 'clock'`: the segments still to play, less the time elapsed |
| Combined totals, outs, shootouts, or a format that does not parse | `basis: 'average'`: elapsed time against the average                |

## Team matchUps

A matchUp with `tieMatchUps` and a `tieFormat` is projected through the tie's values. Its lines can run at the same time, and often do: every singles line of a dual can start together. So the tie is projected on a clock, not by putting lines in order:

1. **Each line is projected on its own.** This gives the minutes it has left for each possible winner. A line that hasn't started begins at its scheduled time (`schedule.isoDateString`) when that is after `now`.
2. **Values come from the tieFormat.**
   - A line with a `matchUpValue` (or a `collectionValueProfiles` value) banks it when it finishes.
   - A collection with a `collectionValue` banks that value for the side that first wins most of the collection's matchUps.
   - Set values bank the sets won.
3. **The clock.** At each minute, every line still to finish is won by side 1, won by side 2, or still playing. The model works out each side's banked value from those states. The tie is decided when a side reaches `winCriteria.valueGoal`, or, with `aggregateValue`, when every line is done.

The tie's projection has `basis: 'tie'`, and `tie` holds:

| Field                 | Meaning                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `banked`              | The value each side holds now                                                                                                |
| `decidedBy`           | The chance the tie is decided by each point in time, every five minutes                                                      |
| `decidingProbability` | `{ matchUpId, probability }` for each line still to finish: the chance its result decides the tie                            |
| `deadMatchUpIds`      | Lines still to be played whose result can no longer change the tie. They are still projected, since a tie may play them out. |
| `lines`               | Each open line's own projection, sorted by matchUpId                                                                         |

`expectedMinutesLeft` is the expected time until the tie is decided, and `range` holds the 10th and 90th percentiles of that time.

## Result

| Field                                    | Meaning                                                   |
| ---------------------------------------- | --------------------------------------------------------- |
| `basis`                                  | `points`, `games`, `clock`, `average` or `tie`            |
| `minPointsLeft`                          | The fewest points that could end it                       |
| `expectedPointsLeft`, `pointsLeftSpread` | The expectation and standard deviation of the points left |
| `expectedMinutesLeft`, `range`           | Minutes, with a band that holds about 80% of finishes     |
| `endsThisSet`                            | The chance it ends in the set in play                     |
| `fractionComplete`                       | 0–1; can go down                                          |
| `winProbability`                         | Each side's chance of winning                             |
| `expectedEnd`                            | An ISO time, when `now` is given                          |

`projections` is a list in the order the matchUps are expected to finish, and `order` holds their matchUpIds in the same order. The order is by expected minutes left. Ties fall to the fewest points left, then to the court, then the court row, then the matchUpId.

`matchUps` may be hydrated or raw. A projection reads only `matchUpId`, `matchUpFormat`, `score`, `schedule` (start time, duration, average minutes, scheduled time, court and court row), `winningSide`, `matchUpStatus`, `matchUpType`, `eventId`, and for a team matchUp its `tieFormat` and `tieMatchUps` (with their `collectionId` and `collectionPosition`).
