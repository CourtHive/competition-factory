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
 * A TEAM LINE IS WON BY A TEAM. A line of a dual that holds one team (its other seat not yet reached) was accepted
 * given an exit whose `winningSide` named the empty side: a RETIRED, WALKOVER or DEFAULTED won by nobody. Such a call is
 * now refused with `MISSING_ASSIGNMENTS` before anything is written, on every route, as a played result on that line
 * already was. What the line's own one-participant rule accepts stands: an exit won by the team present, and a double
 * exit; and a scoring policy that does not require participants lets the result through.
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
  tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome, ...params });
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

describe('a line result won by a side of the dual that holds no team', () => {
  const cases = (['direct', 'executionQueue'] as Route[]).flatMap((route) =>
    [true, false].flatMap((carried) =>
      ['RETIRED', 'WALKOVER', 'DEFAULTED'].map((status) => [route, carried ? 'waiting on an exit' : 'played', status]),
    ),
  );
  it.each(cases)('is refused, nothing written (%s, dual %s, %s)', (route, how, status) => {
    const { lineId, empty } = halfFilledDual({ carried: how === 'waiting on an exit' });
    const outcome = status === RETIRED ? retired(empty) : { matchUpStatus: status, winningSide: empty };
    const before = stored();

    const result = call(route as Route, lineId, outcome);

    expect(result.error?.code).toEqual(MISSING_ASSIGNMENTS.code);
    expect(stored()).toEqual(before);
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

  it('a scoring policy that does not require participants lets the result through', () => {
    const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
    const { lineId, empty } = halfFilledDual({ carried: true, policyDefinitions });
    expect(decide(lineId, { matchUpStatus: WALKOVER, winningSide: empty }).success).toEqual(true);
  });
});
