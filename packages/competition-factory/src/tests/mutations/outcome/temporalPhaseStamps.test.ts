import { compileTemporalPhases } from '@Mutate/matchUps/outcome/apply';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { buildOutcomeView } from '@Mutate/matchUps/outcome/view';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

it('certifies the result and each stamp in order before an uncaptured write', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ nonRandom: 1, drawProfiles: [{ drawSize: 2 }] });
  const event = defined(tournamentRecord.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
  const structure = defined(drawDefinition.structures, 'structures')[0];
  const { matchUpId } = defined(matchUpsOf(structure), 'matchUps')[0];
  const request = {
    matchUpId,
    winningSide: 1,
    matchUpStatus: COMPLETED,
    flags: { propagateRetirementAsExit: false },
  } as const;
  const args = { request, drawDefinition, tournamentRecord, clockFree: true };
  const view = buildOutcomeView(args);
  const result: OutcomeOp = { op: 'setMatchUpResult', matchUpId, matchUpStatus: COMPLETED, winningSide: 1 };
  const matchStamp: OutcomeOp = { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId };
  const structureStamp: OutcomeOp = { op: 'stampUpdatedAt', entity: 'structure', id: structure.structureId };
  const drawStamp: OutcomeOp = { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId };
  const compile = (ops: OutcomeOp[]) => compileTemporalPhases({ args, view, route: 'winner', ops });

  expect(compile([result, matchStamp, structureStamp, drawStamp])).toMatchObject({ result, consumed: 4 });
  expect(compile([result, matchStamp, structureStamp])).toBeUndefined();
  expect(compile([result, matchStamp, structureStamp, drawStamp, drawStamp])).toBeUndefined();
  expect(compile([result, { ...matchStamp, id: 'other-match' }, structureStamp, drawStamp])).toBeUndefined();
  expect(compile([result, structureStamp, matchStamp, drawStamp])).toBeUndefined();
  expect(compile([{ ...result, announcedAs: 'advanceWinner' }, matchStamp, structureStamp, drawStamp])).toBeUndefined();
});
