import { captureNotices } from '../notifications/noticeConformance/harness';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

afterEach(() => engine.reset());

function consolationFinal() {
  const drawId = 'reversed-consolation-final';
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 9000242,
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount: 8, drawId }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false, propagateExitStatus: true } },
  });
  engine.setState(tournamentRecord);
  const { matchUps } = engine.allDrawMatchUps({ drawId, inContext: true });
  const at = (name: string, round: number, position: number) =>
    defined(
      matchUps?.find((m) => m.structureName === name && m.roundNumber === round && m.roundPosition === position),
      'match',
    );
  const score = (name: string, round: number, position: number, winningSide: number, walkover = true) => {
    const outcome = walkover ? { winningSide, matchUpStatus: WALKOVER } : { winningSide };
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: at(name, round, position).matchUpId,
        outcome,
        propagateExitStatus: true,
      }).success,
    ).toBe(true);
  };
  score('Main', 1, 1, 1);
  score('Main', 1, 4, 2);
  score('Main', 1, 2, 1, false);
  score('Consolation', 1, 1, 2);
  score('Main', 2, 1, 2);
  score('Main', 1, 3, 1);
  const record = structuredClone(engine.getTournament().tournamentRecord);
  const draw = defined(defined(record.events, 'events')[0].drawDefinitions, 'draws')[0];
  const structure = defined(
    draw.structures?.find((s) => s.structureName === 'Consolation'),
    'consolation',
  );
  const matches = defined(matchUpsOf(structure), 'consolation matches');
  const stored = (id: string) =>
    defined(
      matches.find((m) => m.matchUpId === id),
      'stored match',
    );
  const first = stored(at('Consolation', 2, 2).matchUpId);
  const second = stored(at('Consolation', 2, 1).matchUpId);
  const receiver = at('Consolation', 3, 1);
  expect([first.winnerMatchUpId, second.winnerMatchUpId]).toEqual([receiver.matchUpId, receiver.matchUpId]);
  const params = {
    drawId,
    matchUpId: at('Main', 2, 2).matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    propagateExitStatus: true,
  };
  return { params, record, first, second, receiver, structure };
}

it('saves both historic winner IDs when opposite seats receive the two exits', () => {
  const { params, first, second, receiver, structure } = consolationFinal();
  expect(engine.setMatchUpStatus(params).success).toBe(true);
  const { drawDefinition } = engine.getEvent({ drawId: params.drawId });
  const final = matchUpsOf(
    defined(
      drawDefinition?.structures?.find((s) => s.structureId === structure.structureId),
      'consolation',
    ),
  )?.find((m) => m.matchUpId === receiver.matchUpId);
  const receipts = defined(final?.sideExitProvenance, 'final provenance');
  const expected = [first, second].map((m) => JSON.stringify(['winner', structure.structureId, m.matchUpId]));
  expect(Object.keys(receipts).sort()).toEqual([...expected].sort());
  expect(expected.map((key) => receipts[key].sourceMatchUpId)).toEqual([first.matchUpId, second.matchUpId]);
});

it.each([
  { name: 'one donor reverses', a: [1, 4], b: [4] },
  { name: 'first donor occupies both seats', a: [2, 4], b: [1, 4] },
  { name: 'second donor occupies both seats', a: [2], b: [2, 4] },
  { name: 'both donors occupy both seats', a: [2, 4], b: [2, 4] },
])('refuses the initiating score before publishing when $name', ({ a, b }) => {
  const { record, params, first, second, receiver } = consolationFinal();
  first.drawPositions = a;
  second.drawPositions = b;
  engine.setState(record);
  const before = structuredClone(engine.getTournament().tournamentRecord);
  for (const force of [false, true]) {
    const notices = captureNotices(() => {
      const result = engine.setMatchUpStatus({ ...params, force });
      expect(result.error).toEqual(INVALID_VALUES);
      for (const id of [receiver.matchUpId, first.matchUpId, second.matchUpId]) expect(result.info).toContain(id);
    });
    expect(notices).toEqual([]);
    expect(engine.getTournament().tournamentRecord).toEqual(before);
  }
});
