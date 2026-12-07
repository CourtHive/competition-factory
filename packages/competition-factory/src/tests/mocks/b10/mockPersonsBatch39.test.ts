import { generateParticipants } from '@Assemblies/generators/mocks/generateParticipants';
import { generatePersons } from '@Assemblies/generators/mocks/generatePersons';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { FEMALE, MALE } from '@Constants/genderConstants';
import { ELO } from '@Constants/ratingConstants';

const ratingsOf = (participants: any[], scaleName: string) =>
  participants.map(
    (participant) =>
      participant.timeItems?.find(({ itemType }) => itemType === `SCALE.RATING.SINGLES.${scaleName}`)?.itemValue,
  );

describe('generatePersons counts', () => {
  it('generates no persons when zero are requested', () => {
    const result: any = generatePersons({ count: 0 });
    expect(result.error).toBeUndefined();
    expect(result.persons).toEqual([]);
  });

  it('defaults to one person when no count is given', () => {
    const result: any = generatePersons();
    expect(result.persons.length).toEqual(1);
  });

  it.each([['2'], ['A'], [-1], [1.5]])('refuses the count %s', (count) => {
    let result: any = generatePersons({ count, sex: MALE });
    expect(result.error).toEqual(INVALID_VALUES);
    result = generatePersons({ count, sex: FEMALE });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('refuses a non-numeric gender count', () => {
    const result: any = generatePersons({ count: 4, gendersCount: { [MALE]: '2', [FEMALE]: 2 } });
    expect(result.error).toEqual(INVALID_VALUES);
  });
});

describe('generateParticipants ratings', () => {
  const category = { categoryName: 'ELO', ratingType: ELO };

  it('rates no participant when zero scaled participants are requested', () => {
    const result: any = mocksEngine.generateParticipants({
      participantsCount: 8,
      scaledParticipantsCount: 0,
      category,
    });
    expect(result.error).toBeUndefined();
    expect(ratingsOf(result.participants, ELO).filter((rating) => rating !== undefined)).toEqual([]);
  });

  it('rates no participant of a draw profile asking for zero scaled participants', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, category, scaledParticipantsCount: 0 }],
      participantsProfile: { scaledParticipantsCount: 4 },
    });
    expect(result.error).toBeUndefined();
    const ratings = ratingsOf(result.tournamentRecord.participants, ELO).filter((rating) => rating !== undefined);
    expect(ratings).toEqual([]);
  });

  it('keeps a supplied rating of zero', () => {
    const result: any = mocksEngine.generateParticipants({
      ratingsValues: [0, 1500],
      scaledParticipantsCount: 2,
      participantsCount: 4,
      category,
    });
    expect(ratingsOf(result.participants, ELO).slice(0, 2)).toEqual([0, 1500]);
  });

  it('keeps every rating at or below a ratingMax of zero, never negative', () => {
    const result: any = mocksEngine.generateParticipants({
      category: { ...category, ratingMax: 0 },
      scaledParticipantsCount: 4,
      participantsCount: 4,
    });
    const ratings = ratingsOf(result.participants, ELO);
    expect(ratings).toEqual([0, 0, 0, 0]);
  });

  it('reads a null custom rating attribute as a value', () => {
    const result: any = mocksEngine.generateParticipants({
      ratingsParameters: {
        CUSTOM: { range: [0, 10], decimalsCount: 0, accessors: ['customRating'], attributes: { note: null } },
      },
      category: { categoryName: 'CUSTOM', ratingType: 'CUSTOM' },
      scaledParticipantsCount: 2,
      participantsCount: 2,
    } as any);
    expect(result.error).toBeUndefined();
    const ratings = ratingsOf(result.participants, 'CUSTOM');
    ratings.forEach((rating) => expect(rating.note).toBeNull());
  });

  it.each([
    ['no range', { decimalsCount: 0 }],
    ['a malformed range', { decimalsCount: 0, range: [0] }],
    [
      'a generated attribute with no range',
      { range: [0, 10], accessors: ['r', 'a'], attributes: { a: { generator: true } } },
    ],
  ])('refuses a custom rating definition with %s', (_label, definition) => {
    const result: any = mocksEngine.generateParticipants({
      ratingsParameters: { CUSTOM: definition },
      category: { categoryName: 'CUSTOM', ratingType: 'CUSTOM' },
      scaledParticipantsCount: 2,
      participantsCount: 2,
    } as any);
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('reads the custom rating guards directly', () => {
    expect(() =>
      generateParticipants({
        ratingsParameters: { CUSTOM: { range: [0, 10], accessors: ['r', 'a'], attributes: { a: null } } },
        category: { categoryName: 'CUSTOM', ratingType: 'CUSTOM' },
        scaledParticipantsCount: 1,
        participantsCount: 1,
      } as any),
    ).not.toThrow();
  });
});

describe('league profiles', () => {
  it('refuses a league whose participant profile is refused', () => {
    const profile = { addressProps: { citiesProfile: { Atlanta: -1 } } };
    let result: any = mocksEngine.generateParticipants({ participantsCount: 2, ...profile } as any);
    expect(result.error).toEqual(INVALID_VALUES);

    result = mocksEngine.generateTournamentRecord({
      leagueProfiles: [{ teamsCount: 2, participantsProfile: profile }],
    } as any);
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it.each([[false], [0], [''], [{}], ['league']])('refuses the leagueProfiles value %s', (leagueProfiles) => {
    const result: any = mocksEngine.generateTournamentRecord({ leagueProfiles } as any);
    expect(result.error).toBeDefined();
    expect(result.success).toBeUndefined();
  });

  it('treats omitted leagueProfiles as no leagues', () => {
    const result: any = mocksEngine.generateTournamentRecord({ leagueProfiles: undefined } as any);
    expect(result.error).toBeUndefined();
    expect(result.tournamentRecord.events ?? []).toEqual([]);
  });
});

describe('event participant ID prefixes', () => {
  it('names the existing event index in participant IDs generated by modifyTournamentRecord', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventName: 'First' }, { eventName: 'Second' }],
    });
    const result: any = mocksEngine.modifyTournamentRecord({
      eventProfiles: [{ eventName: 'Second', participantsProfile: { idPrefix: 'X' }, drawProfiles: [{ drawSize: 4 }] }],
      tournamentRecord,
    } as any);
    expect(result.error).toBeUndefined();
    const ids = tournamentRecord.participants?.map(({ participantId }) => participantId) ?? [];
    expect(ids.some((id) => id.includes('undefined'))).toEqual(false);
    expect(ids.filter((id) => id.includes('X')).every((id) => id.startsWith('E-1-X'))).toEqual(true);
    expect(ids.filter((id) => id.includes('X')).length).toBeGreaterThan(0);
  });
});
