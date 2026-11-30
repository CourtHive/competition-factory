import type { SideExitProvenanceEntry } from '@Types/tournamentTypes';
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { withdrawProducedExits } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

function awardedFinal(status: typeof WALKOVER | typeof DEFAULTED = WALKOVER) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 298,
    drawProfiles: [{ drawId: 'pending-exit', drawType: SINGLE_ELIMINATION, drawSize: 8, participantsCount: 8 }],
  });
  const draw = defined(tournamentRecord.events?.[0].drawDefinitions?.[0], 'draw');
  const structure = defined(draw.structures?.[0], 'structure');
  const matches = defined(matchUpsOf(structure), 'matches');
  const final = defined(
    matches.find((m) => m.roundNumber === 3),
    'final',
  );
  const [arriving, producer] = matches.filter((m) => m.winnerMatchUpId === final.matchUpId);
  expect(arriving).toBeDefined();
  expect(producer).toBeDefined();
  final.drawPositions = [2, 6];
  final.matchUpStatus = status;
  final.winningSide = 2;
  arriving.drawPositions = [2, 6];
  arriving.matchUpStatus = TO_BE_PLAYED;
  producer.drawPositions = [];
  producer.matchUpStatus = status;
  delete producer.winningSide;
  const key = (id: string) => JSON.stringify(['winner', structure.structureId, id]);
  const produced: SideExitProvenanceEntry = {
    sourceMatchUpId: producer.matchUpId,
    matchUpStatus: status,
    previousMatchUpStatus: status === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT,
  };
  final.sideExitProvenance = {
    [key(producer.matchUpId)]: produced,
    [key(arriving.matchUpId)]: { sourceMatchUpId: arriving.matchUpId },
  };
  const { mappedMatchUps } = getMatchUpsMap({ drawDefinition: draw });
  const withdraw = (sourceMatchUpId: string) =>
    withdrawProducedExits({ sourceMatchUpId, drawDefinition: draw, mappedMatchUps });
  return { arriving, producer, final, key, produced, withdraw, matches };
}

it.each([WALKOVER, DEFAULTED] as const)(
  'withdrawing an arrival preserves the separate pending %s until its own producer is withdrawn',
  (status) => {
    const { arriving, producer, final, produced, key, withdraw } = awardedFinal(status);
    expect(withdraw(arriving.matchUpId)).toEqual([]);
    expect(final).toMatchObject({ matchUpStatus: status, winningSide: 2 });
    expect(final.sideExitProvenance).toEqual({ [key(producer.matchUpId)]: produced });
    expect(withdraw(producer.matchUpId)).toMatchObject([{ matchUpId: final.matchUpId }]);
    expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(final.winningSide).toBeUndefined();
    expect(final.sideExitProvenance).toBeUndefined();
  },
);

it.each([
  'different source',
  'different exit',
  'winning source',
  'occupied source',
  'different receiver',
  'missing opposite positions',
  'third feeder',
  'mismatched prior exit',
] as const)('an unplaceable entry from a %s cannot keep the award', (reason) => {
  const { arriving, producer, final, produced, withdraw, matches } = awardedFinal();
  if (reason === 'different source') produced.sourceMatchUpId = 'other';
  if (reason === 'different exit') producer.matchUpStatus = DEFAULTED;
  if (reason === 'winning source') producer.winningSide = 1;
  if (reason === 'occupied source') producer.drawPositions = [2, 6];
  if (reason === 'different receiver') producer.winnerMatchUpId = 'other';
  if (reason === 'missing opposite positions') arriving.drawPositions = [];
  if (reason === 'third feeder')
    defined(
      matches.find((m) => m.roundNumber === 1),
      'additional feeder',
    ).winnerMatchUpId = final.matchUpId;
  if (reason === 'mismatched prior exit') produced.previousMatchUpStatus = DOUBLE_DEFAULT;
  expect(withdraw(arriving.matchUpId)).toMatchObject([{ matchUpId: final.matchUpId }]);
  expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(final.sideExitProvenance).toBeUndefined();
});
