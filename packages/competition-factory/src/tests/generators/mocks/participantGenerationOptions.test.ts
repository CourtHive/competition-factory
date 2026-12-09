import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import { UUIDS } from '@Tools/UUID';

// constants
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import { FEMALE, MALE } from '@Constants/genderConstants';

const SEEDS = [1, 2, 3, 4, 5];

const countOf = (values: unknown[]) =>
  values.reduce<Record<string, number>>((counts, value) => {
    counts[String(value)] = (counts[String(value)] ?? 0) + 1;
    return counts;
  }, {});

describe('a draw gender overriding the tournament-level sex', () => {
  it.each(SEEDS)('pools only the tournament sex; the gendered draw generates its own (seed %s)', (nonRandom) => {
    const result: any = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 100, sex: FEMALE },
      drawProfiles: [{ drawSize: 32 }, { drawSize: 16, gender: MALE }],
      setState: true,
      nonRandom,
    });
    expect(result.error).toBeUndefined();

    const { participants } = tournamentEngine.getParticipants();
    expect(countOf(participants.map(({ person }) => person?.sex))).toEqual({ [FEMALE]: 100, [MALE]: 16 });

    const [femaleDrawId, maleDrawId] = result.drawIds;
    const sexesOf = (drawId: string) => {
      const { drawDefinition } = tournamentEngine.getEvent({ drawId });
      const participantIds = drawDefinition.entries.map(({ participantId }) => participantId);
      const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantIds } });
      return countOf(participants.map(({ person }) => person?.sex));
    };
    expect(sexesOf(femaleDrawId)).toEqual({ [FEMALE]: 32 });
    expect(sexesOf(maleDrawId)).toEqual({ [MALE]: 16 });
  });

  it.each(SEEDS)('pools the men a pooled TEAM draw needs, and otherwise the tournament sex (seed %s)', (nonRandom) => {
    // 3 men's singles and 2 mixed doubles: each pooled team of 5 is dealt 3 men and 2 women from the pool
    const tieFormat = {
      winCriteria: { valueGoal: 3 },
      collectionDefinitions: [
        { collectionId: 'S', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1, gender: MALE },
        { collectionId: 'X', matchUpType: 'DOUBLES', matchUpCount: 2, matchUpValue: 1, gender: 'MIXED' },
      ],
    };
    const result: any = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 40, sex: FEMALE },
      drawProfiles: [
        { eventType: TEAM, tieFormat, drawSize: 4 },
        { drawSize: 8, gender: MALE },
      ],
      setState: true,
      nonRandom,
    });
    expect(result.error).toBeUndefined();

    const { participants } = tournamentEngine.getParticipants({ withIndividualParticipants: true });
    const individuals = participants.filter(({ participantType }) => participantType === INDIVIDUAL);
    // the TEAM draw's doubles lines make the pool 40 PAIRs: its 80 persons are the 12 men four teams need and 68
    // women. The MALE draw generated its own 8 men, which the pool does not hold as well
    expect(countOf(individuals.map(({ person }) => person?.sex))).toEqual({ [FEMALE]: 68, [MALE]: 20 });
    const teams = participants.filter(({ participantType }) => participantType === TEAM);
    for (const team of teams) {
      const sexes = team.individualParticipants.map(({ person }) => person?.sex);
      expect(sexes.filter((sex) => sex === MALE).length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('caller-supplied participant uuids', () => {
  it('uses the supplied ids, in order, for INDIVIDUAL participants and leaves the array untouched', () => {
    const uuids = UUIDS(10);
    const supplied = [...uuids];
    const { participants } = mocksEngine.generateParticipants({ participantsCount: 10, uuids });
    expect(participants.map(({ participantId }) => participantId)).toEqual(supplied);
    expect(uuids).toEqual(supplied);
  });

  it('uses the supplied ids, in order, for PAIR participants and their individuals', () => {
    const uuids = UUIDS(6);
    const supplied = [...uuids];
    const { participants } = mocksEngine.generateParticipants({ participantsCount: 2, participantType: PAIR, uuids });
    // each pair's individuals are generated before the pair itself
    expect(participants.map(({ participantId }) => participantId)).toEqual([
      supplied[2],
      supplied[0],
      supplied[1],
      supplied[5],
      supplied[3],
      supplied[4],
    ]);
    expect(uuids).toEqual(supplied);
  });

  it('generates ids past the end of a short pool', () => {
    const uuids = UUIDS(3);
    const { participants } = mocksEngine.generateParticipants({ participantsCount: 5, uuids });
    const participantIds = participants.map(({ participantId }) => participantId);
    expect(participantIds.slice(0, 3)).toEqual(uuids);
    expect(new Set(participantIds).size).toEqual(5);
  });
});

describe('valuesInstanceLimit with nationalityCodesCount', () => {
  it.each(SEEDS)('raises the count of codes so no code exceeds the limit (seed %s)', (nonRandom) => {
    const { participants } = mocksEngine.generateParticipants({
      nationalityCodesCount: 2,
      valuesInstanceLimit: 5,
      participantsCount: 100,
      nonRandom,
    });
    const counts = countOf(participants.map(({ person }) => person?.nationalityCode));
    expect(Object.keys(counts).length).toEqual(20);
    expect(Math.max(...Object.values(counts))).toEqual(5);
  });

  it('keeps the requested count when the limit already holds', () => {
    const { participants } = mocksEngine.generateParticipants({
      nationalityCodesCount: 4,
      valuesInstanceLimit: 8,
      participantsCount: 32,
    });
    const counts = countOf(participants.map(({ person }) => person?.nationalityCode));
    expect(Object.values(counts)).toEqual([8, 8, 8, 8]);
  });
});
