import { applyUnit, planUnit } from '@Mutate/matchUps/outcome/plan/recordedUnit';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { randomSource, withRandomSource } from '@Tools/prng';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

function fixture() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ nonRandom: 7, drawProfiles: [{ drawSize: 2 }] });
  const event = defined(tournamentRecord.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
  const structure = defined(drawDefinition.structures, 'structures')[0];
  const { matchUpId } = defined(matchUpsOf(structure), 'matches')[0];
  return { records: { tournamentRecord, event, drawDefinition }, matchUpId };
}

it('replays the same random choice once when an accepted unit writes outside its draw', () => {
  const { records, matchUpId } = fixture();
  const original = records.tournamentRecord.tournamentName;
  const choices: number[] = [];
  let draws = 0;

  withRandomSource(
    () => ++draws / 10,
    () => {
      const unit = planUnit({
        records,
        matchUpId,
        run: ({ tournamentRecord }) => {
          const choice = randomSource()();
          choices.push(choice);
          tournamentRecord.tournamentName = String(choice);
          return { success: true };
        },
      });
      expect(records.tournamentRecord.tournamentName).toBe(original);
      expect(choices).toEqual([0.1]);
      expect(unit).toHaveProperty('rehearsed', true);
      if (!('rehearsed' in unit)) throw new Error('expected a rehearsed unit');
      expect(applyUnit(unit)).toEqual({ success: true });
    },
  );

  expect(choices).toEqual([0.1, 0.1]);
  expect(draws).toBe(1);
  expect(records.tournamentRecord.tournamentName).toBe('0.1');
});

it('propagates a writer failure when a unit that threw on the copy runs on the stored record', () => {
  const { records, matchUpId } = fixture();
  const targets: boolean[] = [];
  const failure = new Error('unit writer failed');
  const unit = planUnit({
    records,
    matchUpId,
    run: (target) => {
      targets.push(target.tournamentRecord === records.tournamentRecord);
      throw failure;
    },
  });

  expect(targets).toEqual([false]);
  expect(unit).toHaveProperty('rehearsed', true);
  if (!('rehearsed' in unit)) throw new Error('expected a rehearsed unit');
  expect(() => applyUnit(unit)).toThrow(failure);
  expect(targets).toEqual([false, true]);
});

it('leaves the stored record unchanged when a writer refuses after changing its copy', () => {
  const { records, matchUpId } = fixture();
  const original = records.tournamentRecord.tournamentName;
  const unit = planUnit({
    records,
    matchUpId,
    run: ({ tournamentRecord }) => {
      tournamentRecord.tournamentName = 'temporary change';
      return { error: INVALID_VALUES };
    },
  });

  expect(unit).toEqual({ refused: { error: INVALID_VALUES } });
  expect(records.tournamentRecord.tournamentName).toBe(original);
});

it('refuses a new positional receipt with no incoming feeder before replaying the writer', () => {
  const { records, matchUpId } = fixture();
  const before = structuredClone(records);
  const unit = planUnit({
    records,
    matchUpId,
    checkWrittenReceipts: 'new',
    run: ({ drawDefinition }) => {
      const opening = defined(matchUpsOf(defined(drawDefinition.structures, 'structures')[0]), 'matches')[0];
      opening.sideExitProvenance = { 1: { sourceMatchUpId: 'outside-this-draw', previousMatchUpStatus: 'WALKOVER' } };
      return { success: true };
    },
  });
  expect(unit).toEqual({
    refused: { error: INVALID_VALUES, info: `The receiving feeder for matchUp ${matchUpId} cannot be verified.` },
  });
  expect(records).toEqual(before);
});

it('replays a writer that returns a changed score it detached from its match', () => {
  const { records, matchUpId } = fixture();
  const match = defined(matchUpsOf(defined(records.drawDefinition.structures, 'structures')[0]), 'opening')[0];
  match.score = { scoreStringSide1: '6-2' };
  const original = match.score;
  const result = planUnit({
    records,
    matchUpId,
    returnStoredObjects: true,
    run: ({ drawDefinition }) => {
      const current = defined(matchUpsOf(defined(drawDefinition.structures, 'structures')[0]), 'opening')[0];
      const prior = defined(current.score, 'original score');
      prior.scoreStringSide1 = '6-3';
      current.score = { scoreStringSide1: '6-4' };
      return { success: true, score: prior };
    },
  });
  expect(original.scoreStringSide1).toBe('6-2');
  expect(result).toHaveProperty('rehearsed', true);
  if (!('rehearsed' in result)) throw new Error('expected the writer to replay');
  const applied = applyUnit(result);
  expect('score' in applied && applied.score).toBe(original);
  expect(original.scoreStringSide1).toBe('6-3');
  expect(match.score).toEqual({ scoreStringSide1: '6-4' });
});
