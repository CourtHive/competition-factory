import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';

import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * 2c-1 (outcome v2, 2026-11-13 2c ruling): under `doubleExitPropagateBye: false`, a carried exit converges (RULE 4) at a
 * landing that links its loser on. COMPASS 16/13, seed 20512801: `East|2|1`'s walkover carries its loser into
 * `North|1|1`; `East|2|2`'s walkover then carries into `North|1|1`'s other side.
 *
 * A winner is set only where a seat is held, and a carrier goes on over a loser link only once its exit is decided. So
 * the first carrier waits in `North|1|1`, the walkover pending with no winner, and is never sent on into
 * `Northwest|1|1`: there is no directed participant left for the convergence to remove (the removal v2 once planned
 * here, after v1's `removeDirectedParticipants`, has no landing to act on). The second carrier's arrival converges the
 * two walkovers into a double walkover, which produces on, pending, into `North|2|1` and over the loser link into
 * `Northwest|1|1`, both with nobody in them. The call is planned as that double exit's own (the arrival resolver), and leaves
 * the draw v1's run on a copy leaves.
 */

const entries = vi.hoisted(() => ({ cascades: 0 }));

vi.mock('@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    doubleExitAdvancement: (args: any) => {
      entries.cascades += 1;
      return actual.doubleExitAdvancement(args);
    },
  };
});

const drawId = 'carried-landing-removal';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);
const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

function score(matchUpId: string, outcome: any) {
  const result: any = tournamentEngine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
  expect(result.error).toBeUndefined();
}

type Step = [string, any];
type Scenario = { config: any; setup: () => void; measured: Step; control?: () => void };

/** COMPASS 16/13: every contested `East|1|x` won by side 1, then `East|2|1`'s walkover carries its loser on twice */
const SERVED: Scenario = {
  config: { participantsCount: 13, propagateExitStatus: true, drawSize: 16, drawType: COMPASS, seed: 20512801 },
  setup: () => {
    const firstRound = getDrawMatchUps(drawId).filter(
      (m: any) =>
        m.structureName === 'East' && m.roundNumber === 1 && m.sides?.every((side: any) => side.participantId),
    );
    for (const matchUp of firstRound) score(matchUp.matchUpId, { winningSide: 1 });
    score(find('East|2|1').matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
  },
  // the first carrier waits at the landing: pending, nobody winning it, and nobody sent on over its loser link
  control: () => {
    const landing = find('North|1|1');
    expect([landing.matchUpStatus, landing.winningSide]).toEqual([WALKOVER, undefined]);
    expect(landing.sides.filter((side: any) => side.participantId).length).toEqual(1);
    expect(find('Northwest|1|1').sides?.some((side: any) => side.participantId)).toBeFalsy();
    expect(find('North|2|1').sides?.some((side: any) => side.participantId)).toBeFalsy();
  },
  measured: ['East|2|2', { matchUpStatus: WALKOVER, winningSide: 1 }],
};

/**
 * COMPASS 32/31 (seed 20551581, `anExitThatDeliveredNobodyIsNoOrigin` entered last to first): `East|1|16`'s DEFAULTED
 * carries its loser into West and on; `East|1|15`'s then converges at that landing, whose first carrier was placed past
 * the loser matchUp, in a further structure. The call is planned (the arrival resolver), and leaves the draw v1 leaves
 */
const ONWARD: Scenario = {
  config: { participantsCount: 31, propagateExitStatus: true, drawSize: 32, drawType: COMPASS, seed: 20551581 },
  setup: () => score(find('East|1|16').matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }),
  measured: ['East|1|15', { matchUpStatus: DEFAULTED, winningSide: 1 }],
};

function play({ config, setup, measured, control }: Scenario, expectedBlanks: number) {
  setSubscriptions({ subscriptions: {} });
  expect(prepareDraw(config, drawId, policyDefinitions)).toEqual(true);
  setup();
  control?.();

  const notices: string[] = [];
  const record = (topic: string) => (payloads: any[]) =>
    notices.push(
      ...payloads.map((payload) =>
        JSON.stringify([
          topic,
          payload.matchUp?.matchUpId ?? payload.structureId,
          payload.eventId,
          payload.tournamentId,
        ]),
      ),
    );
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: record(MODIFY_MATCHUP),
      [MODIFY_POSITION_ASSIGNMENTS]: record(MODIFY_POSITION_ASSIGNMENTS),
    },
  });
  entries.cascades = 0;
  score(find(measured[0]).matchUpId, measured[1]);
  // Both source walkovers discard the score. Only the receivers can still have blanks.
  if (measured[1].matchUpStatus === WALKOVER) {
    const raw = storedRecord().events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? []);
    for (const source of ['East|2|1', 'East|2|2']) {
      const id = find(source).matchUpId;
      const match = raw.find((m) => m.matchUpId === id)!;
      expect(match.matchUpStatus).toBe(WALKOVER);
      expect(Object.hasOwn(match, 'score')).toBe(false);
    }
  }
  const stored = getDrawDefinition(drawId).structures.flatMap((structure: any) => structure.matchUps ?? []);
  const blanks = new Set<string>();
  if (expectedBlanks) {
    for (const m of stored) {
      if (!m.score || m.score.sets?.length || m.score.scoreStringSide1 || m.score.scoreStringSide2) continue;
      expect(m.score).toStrictEqual({});
      blanks.add(m.matchUpId);
    }
    expect(blanks.size).toBe(expectedBlanks);
  }
  const draw = getDrawMatchUps(drawId)
    .map((m: any) =>
      JSON.stringify({
        matchUpId: m.matchUpId,
        matchUpStatus: m.matchUpStatus,
        winningSide: m.winningSide,
        drawPositions: m.drawPositions,
        sideExitProvenance: m.sideExitProvenance,
        score: blanks.has(m.matchUpId) ? undefined : m.score,
        matchUpStatusCodes: m.matchUpStatusCodes,
        // v1 stamps a result `setMatchUpState` writes (`applyScoredTime`); the value is the clock's, its presence is not
        scored: !!m.schedule?.scoredTime,
        sides: m.sides?.map((side: any) => [side.sideNumber, side.participantId, side.drawPosition, side.bye]),
      }),
    )
    .sort((a, b) => a.localeCompare(b));
  // the stored matchUps' own keys, whatever order they were written in
  const keys = stored
    .map(
      (m: any) =>
        `${m.matchUpId}:${Object.keys(m)
          .filter((k) => k !== 'score' || !blanks.has(m.matchUpId))
          .sort()
          .join(',')}`,
    )
    .sort((a: string, b: string) => a.localeCompare(b));
  return { draw, keys, blanks, notices: notices.toSorted((a, b) => a.localeCompare(b)), cascades: entries.cascades };
}

it('a carried exit converging at a pending landing that links its loser on: nothing went on, so nothing is removed', () => {
  const v1 = withoutWinnerArrivals(() => play(SERVED, 3));
  const v2 = play(SERVED, 1);
  expect([...v2.blanks].every((id) => v1.blanks.has(id))).toBe(true);

  // the two walkovers converge; the double walkover produces on, pending, with nobody to send
  const landing = find('North|1|1');
  expect([landing.matchUpStatus, landing.winningSide]).toEqual([DOUBLE_WALKOVER, undefined]);
  expect(landing.sides.filter((side: any) => side.participantId).length).toEqual(2);
  for (const produced of ['North|2|1', 'Northwest|1|1']) {
    const matchUp = find(produced);
    expect([matchUp.matchUpStatus, matchUp.winningSide], produced).toEqual([WALKOVER, undefined]);
    expect(
      matchUp.sides?.some((side: any) => side.participantId),
      produced,
    ).toBeFalsy();
  }

  expect(v2.draw).toEqual(v1.draw);
  expect(v2.keys).toEqual(v1.keys);
  expect(v1.notices.length).toBeGreaterThan(0);
  expect(v2.notices).toEqual(v1.notices);
  // withheld, v1's cascade runs; planned, v1 is not asked
  expect(v1.cascades).toBeGreaterThan(0);
  expect(v2.cascades).toEqual(0);
});

it('a landing whose first carrier went on past its loser matchUp is planned as v1 leaves it', () => {
  const v1 = withoutWinnerArrivals(() => play(ONWARD, 1));
  const v2 = play(ONWARD, 0);

  expect(v2.draw).toEqual(v1.draw);
  expect(v2.keys).toEqual(v1.keys);
  expect(v2.notices).toEqual(v1.notices);
  // withheld, v1's cascade runs; planned, v1 is not asked
  expect(v1.cascades).toBeGreaterThan(0);
  expect(v2.cascades).toEqual(0);
});
