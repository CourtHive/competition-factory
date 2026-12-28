import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

/**
 * A REPEATED OUTCOME CHANGES NOTHING ON A RECORD THAT STILL HOLDS THE POSITIONAL `matchUpStatusCodes` ARRAY.
 *
 * DOUBLE_ELIMINATION 8 with 6, `doubleExitPropagateBye: false`: double walkovers in `Main|1|2`, `Main|1|3` and
 * `Main|3|1` leave `Main|4|1` converged and its Decider the BYE it holds, with nobody in it. A record written before
 * 8.0.0 holds the legacy array on every matchUp, empty where no reason was recorded. Entering `Main|3|1`'s double
 * walkover again is satisfied.
 *
 * Before each call the settle asks whether producing the final's convergence into the Decider would move anything
 * (`productionMoves`), by running the production on a copy and comparing it, stamps apart. The production's stamp also
 * removes the legacy array (`dropLegacyStatusCodes`), so on such a record the copy always read as moved: the Decider was
 * written over itself, its empty array removed, the draw and structure stamped, and `modifyMatchUp` and
 * `modifyDrawDefinition` sent. What a stamp removes is part of the stamp, and a production that moves nothing else is
 * not owed.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  setClock();
});

const DRAW_ID = 'legacy-codes-repeat';
const CONFIG = { drawType: DOUBLE_ELIMINATION, participantsCount: 6, drawSize: 8, seed: 20099337 } as const;
const POLICY = { progression: { doubleExitPropagateBye: false } };
const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const at = (coordinates: string) => getDrawMatchUps(DRAW_ID).find((matchUp: any) => key(matchUp) === coordinates);
const stored = (structureName: string) =>
  tournamentEngine
    .getTournament()
    .tournamentRecord.events[0].drawDefinitions[0].structures.find((s: any) => s.structureName === structureName);
const doubleWalkover = (coordinates: string) =>
  tournamentEngine.setMatchUpStatus({
    matchUpId: at(coordinates).matchUpId,
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    propagateExitStatus: false,
    drawId: DRAW_ID,
  });

/** the converged draw, every stored matchUp holding `codes` as a record written before 8.0.0 does */
function converged(codes?: string[]) {
  setClock('2026-11-08T12:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  expect(prepareDraw(CONFIG as any, DRAW_ID, POLICY)).toEqual(true);
  for (const coordinates of ['Main|1|2', 'Main|1|3', 'Main|3|1'])
    expect(doubleWalkover(coordinates).success, coordinates).toEqual(true);
  const { tournamentRecord } = tournamentEngine.getTournament();
  if (codes)
    for (const structure of tournamentRecord.events[0].drawDefinitions[0].structures)
      // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
      for (const matchUp of structure.matchUps ?? []) matchUp.matchUpStatusCodes = [...codes];
  expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
}

function repeated() {
  setClock('2026-11-08T13:00:00.000Z');
  const announced: string[] = [];
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (payloads: any[]) => payloads.forEach(({ matchUp }) => announced.push(matchUp.matchUpId)),
      [MODIFY_DRAW_DEFINITION]: () => announced.push(MODIFY_DRAW_DEFINITION),
    },
  });
  const before = canonicalJson(tournamentEngine.getTournament().tournamentRecord);
  const result = doubleWalkover('Main|3|1');
  return { result, announced, unchanged: canonicalJson(tournamentEngine.getTournament().tournamentRecord) === before };
}

it('CONTROL: on a record written by 8.x the repeat is satisfied, and the Decider is the BYE it holds', () => {
  converged();
  const decider = at('Decider|1|1');
  expect(at('Main|4|1').winnerMatchUpId).toEqual(decider.matchUpId);
  expect(decider.sides.some((side: any) => side.participantId)).toEqual(false);
  const { result, announced, unchanged } = repeated();
  expect(result.success).toEqual(true);
  expect(announced).toEqual([]);
  expect(unchanged).toEqual(true);
});

it.each([
  ['empty', []],
  ['holding a reason', ['', 'WO']],
])(
  'on a record whose matchUps hold the legacy array (%s), the repeat writes and announces nothing',
  (_label, codes) => {
    converged(codes);
    const { result, announced, unchanged } = repeated();
    expect(result.success).toEqual(true);
    expect(announced).toEqual([]);
    expect(unchanged).toEqual(true);
    expect(stored('Decider').matchUps[0].matchUpStatusCodes).toEqual(codes);
  },
);

it('CONTROL: a write that changes a matchUp still removes its legacy array', () => {
  converged([]);
  const changed = tournamentEngine.setMatchUpStatus({
    matchUpId: at('Main|3|1').matchUpId,
    outcome: { matchUpStatus: DOUBLE_DEFAULT },
    propagateExitStatus: false,
    drawId: DRAW_ID,
  });
  expect(changed.success, JSON.stringify(changed.error)).toEqual(true);
  const semifinal = stored('Main').matchUps.find((matchUp: any) => matchUp.matchUpId === at('Main|3|1').matchUpId);
  expect(semifinal.matchUpStatus).toEqual(DOUBLE_DEFAULT);
  expect(semifinal.matchUpStatusCodes).toBeUndefined();
});
