import { replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';
import path from 'path';
import fs from 'fs';

/**
 * A PENDING EXIT SENDS NOBODY ON, AND A WINNER IS SET ONLY WHERE A SEAT IS HELD.
 *
 * A carried single exit that is pending with its carrier present moves nothing until its empty seat is held: there is no
 * winner, the empty seat does not advance, and the carrier is not sent over the loser link. Each schedule below is a
 * census seed (2026-12-02, at 189f54af27) that broke one part of that rule after a single exit had to wait for its
 * seat. Each replays clean, its relational probes included.
 *
 *  - COMPASS 21034311 (off). `West|2|1` was decided for its winner, and its carrier had gone on into `Southwest|1|1`. A
 *    correction further up replaced the winner with a participant carrying an exit of their own. Taking the award back
 *    left the exit pending, but the carrier stayed in `Southwest|1|1`, and the double walkover the arrival then made
 *    found a seat its feeder no longer sends anybody to. The carrier comes back when the award does.
 *  - COMPASS 21028590 (off). Re-scoring `East|1|5` took `West|2|2`'s winner out by another path. Its carrier stayed in
 *    `Southwest|1|1`, a participant standing across a loser link from a matchUp with no result. The forward settle now
 *    asks of every pending single exit whether its carrier stands in its loser target.
 *  - COMPASS 21132874 (off). The carrier taken back had converged with the exit already standing in `Southwest|1|1`. Its
 *    removal left that double walkover in place. What the carried exit decided there goes before the carrier does, so
 *    the convergence dissolves back to the single exit that stood there.
 *  - COMPASS 21047075 (off). A carrier went on past a BYE into `Southwest|2|1`, where a produced exit already waited
 *    on the same side. The arrival awarded the matchUp to the empty side opposite. It now waits, pending, for that side.
 *  - FEED_IN_CHAMPIONSHIP_TO_SF 21070468 (off). Clearing `Main|1|4`'s double walkover withdrew two BYEs in the
 *    consolation. The second release wrote `Consolation|3|1`'s positions as they stood before the first, which put
 *    back a participant the first had taken out. A release now only takes positions out.
 *  - FIRST_MATCH_LOSER_CONSOLATION 21089733 (policy off). Undoing a double walkover dissolved `Consolation|1|2`'s
 *    convergence and awarded the exit kept there to the side just emptied. The kept exit now waits, pending.
 *  - COMPASS 21062247 and 21089181 (policy off). A decided single exit converges when its winner is replaced by a
 *    participant carrying an exit of their own. The carrier it had already sent into `Southwest` is released from that
 *    seat, which the double exit then serves: taken out alone where nothing was played there, or by a position clear
 *    where a result stands.
 *  - COMPASS 32/27 101846 (policy off; a targeted COMPASS hunt, not the census). Clearing `East|1|3`'s double default
 *    took back `West|2|1`'s winner and its carrier. Taking back what the carrier's exit produced also took the
 *    winner's receipt out of `West|3|1`, which reset that matchUp and the produced exit `West|2|2` had sent there, and
 *    `West|3|1` came back as a double walkover. Only entries in the loser target structure go with the carrier.
 *  - COMPASS 32/24 101268 (policy off; the same hunt). A carrier went on past the BYE in `Southwest|1|2` into
 *    `Southwest|2|1` before the exit that sent them converged. They went on only as a carrier, so the release takes
 *    them back out with everything the carry decided (`carriedOnByExitsOnly`), and the seat is served as the double
 *    exit's loser seat.
 *  - COMPASS 32/27 21060039 (off; census at 18640c5c2f, which opened it and nine more like it). `West|2|4`'s carrier
 *    went past `Southwest|1|2`'s BYE into `Southwest|2|1`, carrying `West|2|4`'s walkover there too. When the carrier
 *    came back, only `Southwest|1|2`'s entry went with them, and `Southwest|2|1` kept a walkover nobody had carried.
 *    The carrier's entries go from the whole loser target structure.
 */

type Instance = { arm: 'off' | 'policyoff'; seed: number; config: any; steps: any[]; policyDefinitions?: any };

const FIXTURE = path.join(__dirname, '../../fixtures/exitPropagation/pendingExitCarrierSchedules20261202.jsonl');
const INSTANCES: Instance[] = fs
  .readFileSync(FIXTURE, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));

// CONTROL: an empty or truncated fixture would pass by replaying nothing
it('holds the eleven schedules, each under the arm it was emitted in', () => {
  expect(INSTANCES.map(({ arm, seed }) => `${arm}:${seed}`)).toEqual([
    'off:21034311',
    'off:21028590',
    'off:21132874',
    'off:21047075',
    'off:21070468',
    'policyoff:21089733',
    'policyoff:21062247',
    'policyoff:21089181',
    'policyoff:101846',
    'policyoff:101268',
    'off:21060039',
  ]);
  for (const instance of INSTANCES) {
    expect(instance.config.seed).toEqual(instance.seed);
    expect(instance.steps.length).toBeGreaterThan(0);
    expect(!!instance.policyDefinitions).toEqual(instance.arm === 'policyoff');
  }
});

it.each(INSTANCES.map((instance) => [`${instance.arm}:${instance.seed}`, instance] as const))(
  '%s replays clean',
  (_, instance) => {
    setSubscriptions({});
    const failure = replay(
      instance.config,
      instance.steps,
      `pending-exit-${instance.seed}`,
      instance.policyDefinitions,
    );
    expect(failure).toBeNull();
  },
);
