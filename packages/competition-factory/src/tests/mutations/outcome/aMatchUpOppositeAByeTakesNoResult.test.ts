import { fixtureCalls, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import type { Tournament } from '@Types/tournamentTypes';
import { describe, expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants
import { BYE_WITH_RESULT } from '@Query/drawDefinition/getStructureInconsistencies';
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';

/**
 * A MATCHUP OPPOSITE A BYE IS A BYE: it carries no `winningSide`, no score and no result status, and whoever holds the
 * other position advances through it. A call writing a result there is refused with `INVALID_MATCHUP_STATUS` before
 * anything is written, on every route and under any scoring policy (until 8.0.0 a policy with
 * `requireParticipantsForScoring: false` let any result through, a BYE's win included, and `CANCELLED`, `ABANDONED`
 * and `NOT_PLAYED` were accepted under any policy). A record stored before 8.0.0 holding one is written back to the
 * BYE by the next `setMatchUpStatus` on its draw, and `getDrawInconsistencies` reports it until then (`BYE_WITH_RESULT`).
 */

const drawId = 'oppositeABye';
type Route = 'direct' | 'queue-off' | 'queue-on';
const routes: Route[] = ['direct', 'queue-off', 'queue-on'];
const notRequired = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };

const call = (route: Route, params: any): any =>
  route === 'direct'
    ? engine.setMatchUpStatus(params)
    : engine.executionQueue([{ method: 'setMatchUpStatus', params }], route === 'queue-on');
const stored = () => Object.values(getTournamentRecords())[0] as Tournament;
const main = (record: Tournament = stored()) =>
  record.events![0].drawDefinitions![0].structures!.find((s) => s.stage === 'MAIN')!;
const byeIssues = () =>
  (engine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).filter(
    (issue: any) => issue.issueType === BYE_WITH_RESULT,
  );

function generate({ eventType, policyDefinitions }: { eventType: 'SINGLES' | 'TEAM'; policyDefinitions?: any }) {
  engine.reset();
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawSize: 8,
        eventType,
        participantsCount: 6,
        drawType: 'FIRST_MATCH_LOSER_CONSOLATION',
        ...(eventType === 'TEAM' ? { tieFormat: resolveTieFormat('DOMINANT_DUO') } : {}),
      },
    ],
    policyDefinitions,
    nonRandom: 80,
    setState: true,
  });
  if (eventType === 'TEAM')
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const [bye, adjacent] = matchUpsOf(main())!;
  expect(bye.matchUpStatus).toBe('BYE');
  return { bye, adjacent, occupant: bye.drawPositions![0] };
}

function expectByeStands(matchUpId: string, occupant: number) {
  const bye = matchUpsOf(main())!.find((m) => m.matchUpId === matchUpId)!;
  expect(bye.matchUpStatus).toBe('BYE');
  expect(bye.winningSide).toBeUndefined();
  expect(bye.score?.sets?.length ?? 0).toBe(0);
  for (const line of bye.tieMatchUps ?? []) {
    expect(line.matchUpStatus).toBe('TO_BE_PLAYED');
    expect(line.winningSide).toBeUndefined();
  }
  expect(matchUpsOf(main())!.find((m) => m.matchUpId === bye.winnerMatchUpId)!.drawPositions).toContain(occupant);
  expect(engine.getDrawInconsistencies({ drawId }).valid).toBe(true);
}

const outcomes: any[] = [
  { winningSide: 1 },
  { winningSide: 2 },
  { matchUpStatus: 'WALKOVER', winningSide: 1 },
  { matchUpStatus: 'WALKOVER', winningSide: 2 },
  { matchUpStatus: 'DEFAULTED', winningSide: 2 },
  { matchUpStatus: 'RETIRED', winningSide: 1, score: { sets: [{ side1Score: 3, side2Score: 1 }] } },
  { matchUpStatus: 'IN_PROGRESS', score: { sets: [{ side1Score: 3, side2Score: 1 }] } },
  { matchUpStatus: 'SUSPENDED' },
  { matchUpStatus: 'DOUBLE_WALKOVER' },
  { matchUpStatus: 'DOUBLE_DEFAULT' },
  { matchUpStatus: 'CANCELLED' },
  { matchUpStatus: 'ABANDONED' },
  { matchUpStatus: 'NOT_PLAYED' },
  { matchUpStatus: 'INCOMPLETE' },
];

describe('a result opposite a BYE is refused before anything is written', () => {
  for (const eventType of ['SINGLES', 'TEAM'] as const)
    for (const policyDefinitions of [undefined, notRequired])
      it.each(routes)(`${eventType}, ${policyDefinitions ? 'participants not required' : 'default'} (%s)`, (route) => {
        const { bye, occupant } = generate({ eventType, policyDefinitions });
        for (const outcome of outcomes) {
          const before = JSON.stringify(getTournamentRecords());
          const result = call(route, { drawId, matchUpId: bye.matchUpId, outcome, propagateExitStatus: true });
          expect(result.error?.code).toBe(INVALID_MATCHUP_STATUS.code);
          expect(JSON.stringify(getTournamentRecords())).toBe(before);
        }
        // a clear of a BYE is no result, and changes nothing
        expect(call(route, { drawId, matchUpId: bye.matchUpId, outcome: {} }).success).toBe(true);
        expectByeStands(bye.matchUpId, occupant);
      });

  it.each(routes)('a team arriving opposite a BYE advances, and its dual takes no line result (%s)', (route) => {
    const { adjacent } = generate({ eventType: 'TEAM' });
    // the loser of Main R1P2 is fed into the consolation, opposite a BYE
    expect(playFixtureResult({ drawId, matchUpId: adjacent.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
    const consolation = stored().events![0].drawDefinitions![0].structures!.find((s) => s.stage === 'CONSOLATION')!;
    const fed = engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps!.find(
        (m) =>
          m.structureId === consolation.structureId &&
          !m.collectionId &&
          m.sides?.some((side: any) => side.bye) &&
          m.sides?.some((side: any) => side.participantId),
      )!;
    expect(fed.matchUpStatus).toBe('BYE');
    const team = fed.sides!.find((side: any) => side.participantId)!;
    const next = () => engine.findMatchUp({ drawId, matchUpId: fed.winnerMatchUpId!, inContext: true }).matchUp!;
    expect(next().sides!.some((side: any) => side.participantId === team.participantId)).toBe(true);
    for (const line of fed.tieMatchUps!) {
      const before = JSON.stringify(getTournamentRecords());
      for (const winningSide of [1, 2]) {
        const params = { drawId, matchUpId: line.matchUpId, outcome: { matchUpStatus: 'DEFAULTED', winningSide } };
        expect(call(route, params).error?.code).toBe(INVALID_MATCHUP_STATUS.code);
      }
      expect(JSON.stringify(getTournamentRecords())).toBe(before);
    }
    expect(engine.getDrawInconsistencies({ drawId }).valid).toBe(true);
  });
});

describe('a record stored before 8.0.0 holding a result opposite a BYE', () => {
  /** the shapes older writers stored at the BYE dual: the lines' tally written on the dual beside the BYE */
  function plantTeam(shape: 'IN_PROGRESS' | 'occupant won' | 'BYE won') {
    const { bye, adjacent, occupant } = generate({ eventType: 'TEAM' });
    const record = structuredClone(stored());
    const dual = matchUpsOf(main(record))!.find((m) => m.matchUpId === bye.matchUpId)!;
    const lines = dual.tieMatchUps!;
    Object.assign(lines[1], { matchUpStatus: 'DEFAULTED', winningSide: 2 });
    Object.assign(lines[2], { matchUpStatus: 'DEFAULTED', winningSide: shape === 'BYE won' ? 2 : 1 });
    if (shape !== 'IN_PROGRESS') Object.assign(lines[0], { matchUpStatus: 'DEFAULTED', winningSide: 1 });
    const winningSide = { IN_PROGRESS: undefined, 'occupant won': 1, 'BYE won': 2 }[shape];
    Object.assign(dual, { matchUpStatus: winningSide ? 'COMPLETED' : 'IN_PROGRESS', winningSide });
    expect(engine.setState(record).success).toBe(true);
    expect(byeIssues().map((issue: any) => issue.matchUpId)).toEqual([bye.matchUpId]);
    return { bye, adjacent, occupant };
  }

  for (const shape of ['IN_PROGRESS', 'occupant won'] as const)
    it.each(routes)(`${shape}: the next write makes the dual the BYE and clears its lines (%s)`, (route) => {
      const { bye, adjacent, occupant } = plantTeam(shape);
      for (const request of fixtureCalls({ drawId, matchUpId: adjacent.matchUpId, outcome: { winningSide: 1 } })) {
        expect(call(route, request).success).toBe(true);
      }
      expect(byeIssues()).toEqual([]);
      expectByeStands(bye.matchUpId, occupant);
    });

  it('a BYE that won is reported and left as it stands', () => {
    const { bye, adjacent } = plantTeam('BYE won');
    expect(playFixtureResult({ drawId, matchUpId: adjacent.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
    const dual = matchUpsOf(main())!.find((m) => m.matchUpId === bye.matchUpId)!;
    expect([dual.matchUpStatus, dual.winningSide]).toEqual(['COMPLETED', 2]);
    expect(byeIssues().map((issue: any) => issue.matchUpId)).toEqual([bye.matchUpId]);
  });

  it.each(routes)('a singles BYE holding a result is the BYE again after the next write (%s)', (route) => {
    for (const planted of [{ matchUpStatus: 'CANCELLED' }, { matchUpStatus: 'COMPLETED', winningSide: 1 }]) {
      const { bye, adjacent, occupant } = generate({ eventType: 'SINGLES' });
      const record = structuredClone(stored());
      Object.assign(
        matchUpsOf(main(record))!.find((m) => m.matchUpId === bye.matchUpId)!,
        planted,
      );
      expect(engine.setState(record).success).toBe(true);
      expect(byeIssues()).toHaveLength(1);
      expect(call(route, { drawId, matchUpId: adjacent.matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
      expectByeStands(bye.matchUpId, occupant);
    }
  });
});
