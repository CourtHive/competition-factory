import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';

import { resolveTieFormat } from '@courthive/competition-catalogue';
import { describe, expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';

/**
 * A TEAM DUAL OPPOSITE A BYE IS A BYE. Its team advances without playing, as soon as its seat is held, and none of its
 * lines takes a result: a winner for either side (the team present or the BYE), a score, or a result status. Such a
 * line call is refused with `INVALID_MATCHUP_STATUS` before anything is written, on every route and under any scoring
 * policy; the dual stays the BYE and its team stays a round on. Until 8.0.0 the lines were accepted, their tally
 * rewrote the dual `IN_PROGRESS` and then `COMPLETED` beside the BYE, and only a line that would clinch it for the BYE
 * was refused. A clear of such a line stays the no-op it was.
 */

const drawId = 'team-bye';
type Route = 'direct' | 'queue-off' | 'queue-on';
const routes: Route[] = ['direct', 'queue-off', 'queue-on'];

const structure = () => engine.getEvent({ drawId }).drawDefinition!.structures.find((s) => s.stage === 'MAIN')!;
const call = (route: Route, params: any): any =>
  route === 'direct'
    ? engine.setMatchUpStatus(params)
    : engine.executionQueue([{ method: 'setMatchUpStatus', params }], route === 'queue-on');
const valid = () => engine.getDrawInconsistencies({ drawId }).valid;

function generate(policyDefinitions?: any) {
  engine.reset();
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawSize: 8,
        participantsCount: 6,
        eventType: 'TEAM',
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
        drawType: 'FIRST_MATCH_LOSER_CONSOLATION',
      },
    ],
    policyDefinitions,
    nonRandom: 80,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const [dual, adjacent] = structure().matchUps!;
  const byePosition = dual.drawPositions![1];
  expect(structure().positionAssignments!.find((a) => a.drawPosition === byePosition)?.bye).toBe(true);
  return { dual, adjacent };
}

/** the dual is the BYE, its lines hold nothing, and its team stands in the next dual */
function expectBye(dualMatchUpId: string, teamPosition: number) {
  const dual = structure().matchUps!.find((m) => m.matchUpId === dualMatchUpId)!;
  expect(dual.matchUpStatus).toBe('BYE');
  expect(dual.winningSide).toBeUndefined();
  for (const line of dual.tieMatchUps!) {
    expect(line.matchUpStatus).toBe('TO_BE_PLAYED');
    expect(line.winningSide).toBeUndefined();
  }
  const next = structure().matchUps!.find((m) => m.matchUpId === dual.winnerMatchUpId)!;
  expect(next.drawPositions).toContain(teamPosition);
  expect(valid()).toBe(true);
}

const sets = { sets: [{ side1Score: 6, side2Score: 2, winningSide: 1 }] };
const lineOutcomes: any[] = [
  { matchUpStatus: 'DEFAULTED', winningSide: 2 },
  { matchUpStatus: 'DEFAULTED', winningSide: 1 },
  { matchUpStatus: 'WALKOVER', winningSide: 1 },
  { matchUpStatus: 'RETIRED', winningSide: 1, score: sets },
  { winningSide: 1 },
  { winningSide: 2 },
  { matchUpStatus: 'IN_PROGRESS', score: { sets: [{ side1Score: 3, side2Score: 1 }] } },
  { matchUpStatus: 'DOUBLE_WALKOVER' },
  { matchUpStatus: 'CANCELLED' },
];

describe('a line of a TEAM dual opposite a BYE takes no result', () => {
  for (const policy of ['default', 'participants not required'])
    it.each(routes)(`refused before anything is written, ${policy} (%s)`, (route) => {
      const policyDefinitions =
        policy === 'default' ? undefined : { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
      const { dual } = generate(policyDefinitions);
      const teamPosition = dual.drawPositions![0];
      expectBye(dual.matchUpId, teamPosition);
      for (const line of dual.tieMatchUps!)
        for (const outcome of lineOutcomes) {
          const before = JSON.stringify(getTournamentRecords());
          const result = call(route, { drawId, matchUpId: line.matchUpId, outcome });
          expect(result.error?.code).toBe(INVALID_MATCHUP_STATUS.code);
          expect(JSON.stringify(getTournamentRecords())).toBe(before);
        }
      expectBye(dual.matchUpId, teamPosition);
    });

  it.each(routes)('a clear of such a line changes nothing (%s)', (route) => {
    const { dual } = generate();
    const before = JSON.stringify(structure());
    const result = call(route, { drawId, matchUpId: dual.tieMatchUps![0].matchUpId, outcome: {} });
    expect(result.success).toBe(true);
    expect(JSON.stringify(structure())).toBe(before);
    expectBye(dual.matchUpId, dual.drawPositions![0]);
  });

  it.each(routes)('the dual itself takes no result either (%s)', (route) => {
    const { dual } = generate();
    for (const outcome of [{ winningSide: 1 }, { matchUpStatus: 'WALKOVER', winningSide: 2 }, { score: sets }]) {
      const before = JSON.stringify(getTournamentRecords());
      const result = call(route, { drawId, matchUpId: dual.matchUpId, outcome });
      expect(result.error?.code).toBe(INVALID_MATCHUP_STATUS.code);
      expect(JSON.stringify(getTournamentRecords())).toBe(before);
    }
    expectBye(dual.matchUpId, dual.drawPositions![0]);
  });

  it('the team advanced past the BYE meets whoever arrives, and the BYE stays a BYE', () => {
    for (const exitFirst of [false, true]) {
      const { dual, adjacent } = generate();
      const teamPosition = dual.drawPositions![0];
      const outcome = exitFirst ? { matchUpStatus: 'DOUBLE_WALKOVER' } : { winningSide: 1 };
      expect(playFixtureResult({ drawId, matchUpId: adjacent.matchUpId, outcome }).success).toBe(true);
      const line = dual.tieMatchUps![1].matchUpId;
      const refused = engine.setMatchUpStatus({ drawId, matchUpId: line, outcome: { winningSide: 1 } });
      expect(refused.error?.code).toBe(INVALID_MATCHUP_STATUS.code);
      expectBye(dual.matchUpId, teamPosition);
      const next = structure().matchUps!.find((m) => m.matchUpId === dual.winnerMatchUpId)!;
      expect(next.drawPositions).toHaveLength(exitFirst ? 1 : 2);
    }
  });
});
