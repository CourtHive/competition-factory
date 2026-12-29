import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A LINE OF A DUAL THAT HOLDS ONE TEAM, its other seat not yet reached. Play needs both teams: a played result or a
 * RETIRED there is refused with `MISSING_ASSIGNMENTS` before anything is written, on every route and under any scoring
 * policy. A WALKOVER or a DEFAULTED is not play. It is given to a player of the team that is there, or against one who
 * cannot play and has no replacement, so it is accepted for either side, whatever the scoring policy requires. A double
 * exit names no winner and is accepted as well.
 */

type Route = 'direct' | 'executionQueue';
const drawId = 'emptySideLine';

const all = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const dualAt = (structureName: string, roundNumber: number, roundPosition: number): any =>
  all().find(
    (matchUp) =>
      !matchUp.collectionId &&
      matchUp.structureName === structureName &&
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition,
  );
const decide = (matchUpId: string, outcome: any, params: any = {}): any =>
  playFixtureResult({ drawId, matchUpId, outcome, ...params });
const retired = (winningSide: number) => ({
  ...mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide }).outcome,
  matchUpStatus: RETIRED,
});

function call(route: Route, matchUpId: string, outcome: any): any {
  const params = { drawId, matchUpId, outcome };
  if (route === 'direct') return tournamentEngine.setMatchUpStatus(params);
  return tournamentEngine.executionQueue([{ method: 'setMatchUpStatus', params }]);
}

/**
 * The Main R1P3 loser in the Consolation's R1P2, waiting for the Main R1P4 loser: by a DEFAULTED carried there (the
 * dual waiting on the exit), or by a played result. Returns the dual's line played to three sets, and the empty side.
 */
function halfFilledDual({ carried, policyDefinitions }: { carried: boolean; policyDefinitions?: any }) {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawSize: 8,
        drawType: FEED_IN_CHAMPIONSHIP,
        eventType: TEAM,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
      },
    ],
    policyDefinitions,
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
  const outcome = carried ? { matchUpStatus: DEFAULTED, winningSide: 1 } : { winningSide: 1 };
  expect(decide(dualAt('Main', 1, 3).matchUpId, outcome, { propagateExitStatus: true }).success).toEqual(true);
  const dual = dualAt('Consolation', 1, 2);
  // CONTROL: one seat holds a team, the other none
  const empty = dual.sides.find((side: any) => !side.participantId).sideNumber;
  const present = 3 - empty;
  expect(dual.sides.find((side: any) => side.sideNumber === present).participantId).toBeDefined();
  const line = dual.tieMatchUps.find((tieMatchUp: any) => tieMatchUp.matchUpFormat?.startsWith('SET3'));
  return { lineId: line.matchUpId, empty, present };
}

const stored = () => JSON.stringify(getTournamentRecords());

describe('a retirement won by a side of the dual that holds no team', () => {
  const cases = (['direct', 'executionQueue'] as Route[]).flatMap((route) =>
    [true, false].map((carried) => [route, carried ? 'waiting on an exit' : 'played']),
  );
  it.each(cases)('is refused, nothing written (%s, dual %s)', (route, how) => {
    const { lineId, empty } = halfFilledDual({ carried: how === 'waiting on an exit' });
    const before = stored();

    const result = call(route as Route, lineId, retired(empty));

    expect(result.error?.code).toEqual(MISSING_ASSIGNMENTS.code);
    expect(stored()).toEqual(before);
  });
});

describe('a walkover or a default on a line before the opposing team arrives', () => {
  const cases = (['direct', 'executionQueue'] as Route[]).flatMap((route) =>
    [true, false].flatMap((carried) =>
      [true, false, undefined].flatMap((required) =>
        ([WALKOVER, DEFAULTED] as const).flatMap((status) =>
          (['empty', 'present'] as const).map((winner) => [route, carried, required, status, winner] as const),
        ),
      ),
    ),
  );
  it.each(cases)('is accepted (%s, carried %s, participants required %s, %s won by the %s side)', (...args) => {
    const [route, carried, required, matchUpStatus, winner] = args;
    const policyDefinitions =
      required === undefined ? undefined : { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: required } };
    const sides = halfFilledDual({ carried, policyDefinitions });
    const winningSide = sides[winner];

    const result = call(route, sides.lineId, { matchUpStatus, winningSide });

    expect(result.error).toBeUndefined();
    const line = dualAt('Consolation', 1, 2).tieMatchUps.find((each: any) => each.matchUpId === sides.lineId);
    expect(line).toMatchObject({ matchUpStatus, winningSide });
  });
});

describe('what the line rule accepts stands', () => {
  it.each<[string, (present: number) => any]>([
    ['WALKOVER', (present) => ({ matchUpStatus: WALKOVER, winningSide: present })],
    ['DOUBLE_WALKOVER', () => ({ matchUpStatus: DOUBLE_WALKOVER })],
  ])('a %s won by the team present, or naming no winner', (status, outcome) => {
    const { lineId, present } = halfFilledDual({ carried: true });
    const result = decide(lineId, outcome(present));
    expect(result.success).toEqual(true);
    const line = dualAt('Consolation', 1, 2).tieMatchUps.find((tieMatchUp: any) => tieMatchUp.matchUpId === lineId);
    expect(line.matchUpStatus).toEqual(status);
  });

  it.each([true, false])('a retirement is play, and needs both teams (participants required: %s)', (required) => {
    const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: required } };
    const { lineId, present } = halfFilledDual({ carried: true, policyDefinitions });
    const before = stored();
    expect(decide(lineId, retired(present)).error?.code).toEqual(MISSING_ASSIGNMENTS.code);
    expect(stored()).toEqual(before);
  });
});
