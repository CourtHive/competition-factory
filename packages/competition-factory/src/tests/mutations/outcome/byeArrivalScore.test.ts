import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { requireItemStructure } from '@Tests/helpers/structureKind';
import * as outcomeDecision from '@Mutate/matchUps/outcome/decide';
import { applyOutcomeOps } from '@Mutate/matchUps/outcome/ops';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

afterEach(() => vi.restoreAllMocks());

function fourDraw() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, automated: false }],
    nonRandom: 1,
  });
  const event = tournamentRecord.events![0];
  const drawDefinition = event.drawDefinitions![0];
  const structure = requireItemStructure(drawDefinition.structures![0]);
  const final = structure.matchUps!.find((m) => m.roundNumber === 2)!;
  return { tournamentRecord, drawDefinition, structure, final, event };
}

it.each([
  { label: 'absent', score: undefined },
  { label: 'blank', score: { scoreStringSide1: '', scoreStringSide2: '' } },
  {
    label: 'played',
    score: { scoreStringSide1: '6-2', scoreStringSide2: '2-6', sets: [{ side1Score: 6, side2Score: 2 }] },
  },
])('preserves the receiving score ($label) when a position advances through a BYE', ({ score }) => {
  const { drawDefinition, final } = fourDraw();
  if (score) final.score = score;
  else delete final.score;
  const matchUpId = final.matchUpId;
  expect(
    applyOutcomeOps(drawDefinition, [
      { op: 'setMatchUpDrawPositions', matchUpId, drawPositions: [2], advancesThroughBye: true },
    ]),
  ).toEqual({});
  expect(final.drawPositions).toEqual([2]);
  expect(Object.hasOwn(final, 'score')).toBe(score !== undefined);
  expect(final.score).toEqual(score);

  expect(
    applyOutcomeOps(drawDefinition, [
      { op: 'setMatchUpDrawPositions', matchUpId, drawPositions: [], removedDrawPosition: 2 },
    ]),
  ).toEqual({});
  expect(final.score).toBeUndefined();
});

it.each(['planned', 'direct'])('keeps the receiving score during a %s BYE placement', (route) => {
  const { tournamentRecord, drawDefinition, structure, final, event } = fourDraw();
  const blank = { scoreStringSide1: '', scoreStringSide2: '' };
  final.score = blank;
  tournamentEngine.setState(tournamentRecord, false);
  const params = { drawId: drawDefinition.drawId, structureId: structure.structureId, drawPosition: 1 };
  const result =
    route === 'planned'
      ? tournamentEngine.assignDrawPositionBye(params)
      : assignDrawPositionBye({ ...params, tournamentRecord, drawDefinition, event });
  expect(result.success).toBe(true);
  expect(final.drawPositions).toEqual([2]);
  expect(final.score).toEqual(blank);
});

it.each([false, true])(
  'preserves a cleared consolation score when a double exit advances its opponent (replay %s)',
  (replay) => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP }],
      nonRandom: 1,
    });
    const draw = tournamentRecord.events![0].drawDefinitions![0];
    const [main, consolation] = draw.structures!.map(requireItemStructure);
    const firstRound = (n: number) => main.matchUps!.find((m) => m.roundNumber === 1 && m.roundPosition === n)!;
    const receivingMatchUp = () => consolation.matchUps!.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
    tournamentEngine.setState(tournamentRecord, false);
    const drawId = draw.drawId;
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: firstRound(2).matchUpId, outcome: { winningSide: 1 } })
        .success,
    ).toBe(true);
    const blank = { scoreStringSide1: '', scoreStringSide2: '' };
    receivingMatchUp().score = blank;
    const held = [...receivingMatchUp().drawPositions!];
    expect(held).toHaveLength(1);
    if (replay) vi.spyOn(outcomeDecision, 'decideOutcomeV2').mockReturnValue({});
    expect(
      tournamentEngine.setMatchUpStatus({
        drawId,
        matchUpId: firstRound(1).matchUpId,
        outcome: { matchUpStatus: DOUBLE_WALKOVER },
      }).success,
    ).toBe(true);
    expect(receivingMatchUp().drawPositions).toHaveLength(2);
    expect(receivingMatchUp().drawPositions).toContain(held[0]);
    expect(receivingMatchUp().score).toEqual(blank);
  },
);
