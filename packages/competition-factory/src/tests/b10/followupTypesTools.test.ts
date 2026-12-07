import { getRatingConvertedFromELO, getRatingConvertedToELO } from '@Helpers/ratings/eloConversions';
import { getRoundRobinGroupMatchUps } from '@Helpers/drawTopology/roundRobin/roundRobinGroups';
import { getDrawTypeCoercion } from '@Generators/drawDefinitions/getDrawTypeCoercion';
import { getTournamentRecord, setTournamentRecord } from '@Global/state/syncGlobalState';
import { generatePersons } from '@Assemblies/generators/mocks/generatePersons';
import { calculateNewRatings } from '@Helpers/ratings/calculateNewRatings';
import { buildCounters, filterCountersBySet } from '@Scoring/statistics/counters';
import { accumulate } from '@Functions/reducers/accumulate';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { rgbToHex } from '@Functions/global/logColors';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import { createSeededRandom } from '@Tools/prng';
import { isPowerOf2 } from '@Tools/math';
import { JSON2CSV } from '@Tools/json';

// constants
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES, VALUE_UNCHANGED } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { ELO, WTN } from '@Constants/ratingConstants';
import { FEMALE, MALE } from '@Constants/genderConstants';
import { SINGLES } from '@Constants/eventConstants';
import { RATING } from '@Constants/scaleConstants';

describe('published types describe the runtime (types asserted in typeAssertions/followupTypeCorrections.ts)', () => {
  it('a per-draw-type coercion threshold is returned as the number the policy holds', () => {
    const policyDefinitions: any = { [POLICY_TYPE_DRAWS]: { drawTypeCoercion: { [ROUND_ROBIN]: 5 } } };
    expect(getDrawTypeCoercion({ policyDefinitions, drawType: ROUND_ROBIN })).toEqual(5);
  });

  it('the published-draws map holds each event with its drawIds', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
    tournamentEngine.publishEvent({ eventId });
    let result: any = tournamentEngine.bulkUpdatePublishedEventIds({ outcomes: [{ eventId, drawId }] });
    expect(result.eventIdPublishedDrawIdsMap).toEqual({ [eventId]: [drawId] });
    result = tournamentEngine.bulkUpdatePublishedEventIds({ outcomes: [{ eventId: 'other', drawId: 'x' }] });
    expect(result.eventIdPublishedDrawIdsMap).toEqual({ other: ['x'] });
  });

  it('a three-player group has six ordered drawPosition pairs', () => {
    const result: any = getRoundRobinGroupMatchUps({ drawPositions: [1, 2, 3] });
    expect(result.groupMatchUps).toEqual([
      [1, 2],
      [1, 3],
      [2, 1],
      [2, 3],
      [3, 1],
      [3, 2],
    ]);
  });

  it('an unknown tournamentId finds no record', () => {
    setTournamentRecord({ tournamentId: 'known' });
    expect(getTournamentRecord('unknown')).toBeUndefined();
  });

  it('out of context, the draw lookup and the grouped draw query return stored matchUps without parent ids', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const matchUpId = drawDefinition.structures[0].matchUps[0].matchUpId;

    const stored: any = findDrawMatchUp({ drawDefinition, matchUpId }).matchUp;
    expect(stored.drawId).toBeUndefined();
    const hydrated: any = findDrawMatchUp({ drawDefinition, matchUpId, inContext: true }).matchUp;
    expect(hydrated.drawId).toEqual(drawId);

    const result: any = tournamentEngine.drawMatchUps({ drawId, inContext: false });
    const raw = [...(result.upcomingMatchUps ?? []), ...(result.pendingMatchUps ?? [])];
    expect(raw.length).toBeGreaterThan(0);
    expect(raw.every((matchUp) => matchUp.drawId === undefined && matchUp.structureId === undefined)).toEqual(true);
  });
});

describe('finishingPositionLimit', () => {
  it('a limit below a round lowest position is refused at generation', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ eventProfiles: [{ participantsProfile: { participantsCount: 4 } }] });
    tournamentEngine.setState(tournamentRecord);
    let result: any = tournamentEngine.generateDrawDefinition({
      drawType: SINGLE_ELIMINATION,
      finishingPositionLimit: 2,
      drawSize: 4,
      eventId,
    });
    expect(result.error).toEqual(INVALID_VALUES);

    // a limit no round falls below caps the ranges as before
    result = tournamentEngine.generateDrawDefinition({
      drawType: SINGLE_ELIMINATION,
      finishingPositionLimit: 3,
      drawSize: 4,
      eventId,
    });
    expect(result.success).toEqual(true);
    const firstRound = result.drawDefinition.structures[0].matchUps.find((m) => m.roundNumber === 1);
    expect(firstRound.finishingPositionRange.loser).toEqual([3, 3]);
  });
});

describe('JSON2CSV without a delimiter', () => {
  it('quotes only a value holding the column joiner, a quote or a newline', () => {
    const csv = JSON2CSV([{ a: 'x,y', b: 'say "hi"', c: 'line\nbreak', d: 'plain', e: 0 }], { delimiter: '' });
    expect(csv).toEqual('a,b,c,d,e\r\n"x,y","say ""hi""","line\nbreak",plain,0');
  });

  it('quotes a value holding a custom column joiner', () => {
    const csv = JSON2CSV([{ a: 'x;y', b: 'x,y' }], { delimiter: '', columnJoiner: ';' });
    expect(csv).toEqual('a;b\r\n"x;y";x,y');
  });
});

describe('statistics hand categories', () => {
  const point = (attributes: any) => ({ server: 0, serve: 1, set: 0, game: 0, ...attributes });

  it('store raw points, attributed to the player who hit the shot', () => {
    const errorPoint = point({ winner: 0, result: 'Unforced Error', hand: 'Backhand' });
    const winnerPoint = point({ winner: 1, result: 'Winner', hand: 'Forehand' });
    const counters = buildCounters([errorPoint, winnerPoint] as any);
    // side 1 hit the unforced error and the winner
    expect(counters.teams[1].Backhand).toEqual([errorPoint]);
    expect(counters.teams[1].Forehand).toEqual([winnerPoint]);
    expect(counters.teams[0].Backhand).toBeUndefined();
  });

  it('an explicit shotBy names the hitter', () => {
    const shot = point({ winner: 0, result: 'Forced Error', hand: 'Forehand', shotBy: 0 });
    const counters = buildCounters([shot] as any);
    expect(counters.teams[0].Forehand).toEqual([shot]);
  });

  it('are kept by the per-set filter', () => {
    const first = point({ winner: 1, result: 'Winner', hand: 'Forehand', set: 0 });
    const second = point({ winner: 1, result: 'Winner', hand: 'Forehand', set: 1 });
    const filtered = filterCountersBySet(buildCounters([first, second] as any), 1);
    expect(filtered.teams[1].Forehand).toEqual([second]);
  });
});

describe('accumulate', () => {
  it('sums numeric strings as numbers', () => {
    expect(accumulate([1, '2' as any, 3])).toEqual(6);
  });
});

describe('mock gender counts', () => {
  it('an explicit 0 is a count, not an absent one that falls through to the requested sex', () => {
    const generate = (gendersCount) =>
      generatePersons({ count: 6, sex: MALE, gendersCount, random: createSeededRandom(7) }).persons;
    const explicitZero: any = generate({ [MALE]: 0 });
    const absent: any = generate({});
    // absent, the six are drawn as males; with none requested by gender they are drawn without one and then kept
    // to the requested sex, so the same seed draws different persons
    expect(explicitZero.map(({ firstName, lastName }) => `${firstName} ${lastName}`)).not.toEqual(
      absent.map(({ firstName, lastName }) => `${firstName} ${lastName}`),
    );
    expect(explicitZero.every(({ sex }) => sex === MALE)).toEqual(true);
  });

  it("a drawProfile's gender overrides the tournament-level sex (documented example)", () => {
    const result: any = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 100, sex: FEMALE },
      drawProfiles: [{ drawSize: 32 }, { drawSize: 16, gender: MALE }],
    });
    expect(result.error).toBeUndefined();
    tournamentEngine.setState(result.tournamentRecord);
    const [femaleDrawId, maleDrawId] = result.drawIds;
    const sexesOf = (drawId: string) => {
      const { drawDefinition } = tournamentEngine.getEvent({ drawId });
      const ids = drawDefinition.entries.map(({ participantId }) => participantId);
      const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantIds: ids } });
      return [...new Set(participants.map(({ person }) => person?.sex))];
    };
    expect(sexesOf(maleDrawId)).toEqual([MALE]);
    // the shared pool holds the tournament's sex beside the persons counted for the MALE draw, as it always has
    expect(sexesOf(femaleDrawId)).toContain(FEMALE);
  });

  it('refuses a requested sex that a gender count contradicts', () => {
    let result: any = generatePersons({ count: 2, sex: MALE, gendersCount: { [FEMALE]: 2 } });
    expect(result.error).toEqual(INVALID_VALUES);
    result = generatePersons({ count: 2, sex: FEMALE, gendersCount: { [MALE]: 1, [FEMALE]: 1 } });
    expect(result.error).toEqual(INVALID_VALUES);
    result = mocksEngine.generateParticipants({ participantsCount: 2, sex: MALE, gendersCount: { [FEMALE]: 2 } });
    expect(result.error).toEqual(INVALID_VALUES);

    // a count of the requested sex, or of none of the other, is consistent
    result = generatePersons({ count: 2, sex: MALE, gendersCount: { [MALE]: 2, [FEMALE]: 0 } });
    expect(result.persons.map(({ sex }) => sex)).toEqual([MALE, MALE]);
  });
});

describe('inverted-scale rating conversion', () => {
  it('maps the ends of WTN to the ends of ELO, both ways, and never leaves either scale', () => {
    expect(getRatingConvertedToELO({ sourceRatingType: WTN, sourceRating: 40 })).toEqual(0);
    expect(getRatingConvertedToELO({ sourceRatingType: WTN, sourceRating: 39 })).toBeGreaterThan(0);
    expect(getRatingConvertedToELO({ sourceRatingType: WTN, sourceRating: 1 })).toEqual(3000);
    expect(getRatingConvertedFromELO({ targetRatingType: WTN, sourceRating: 3000 })).toEqual(1);
    expect(getRatingConvertedFromELO({ targetRatingType: WTN, sourceRating: 0 })).toEqual(40);
    expect(getRatingConvertedFromELO({ targetRatingType: WTN, sourceRating: 3500 })).toEqual(1);
    expect(getRatingConvertedToELO({ sourceRatingType: WTN, sourceRating: 0.5 })).toEqual(3000);
  });

  it('dynamic WTN ratings reflect about the scale, so a top rating stays on the scale', () => {
    const result: any = calculateNewRatings({ ratingType: WTN, winnerRating: 1, loserRating: 2 });
    expect(result.newWinnerRating).toBeGreaterThanOrEqual(1);
    expect(result.newLoserRating).toBeLessThanOrEqual(40);
    // the converted ELO of WTN 20 is the middle of the scale, so an even match moves by K / 2 in ELO
    const even: any = calculateNewRatings({ ratingType: WTN, winnerRating: 20, loserRating: 20 });
    expect(even.newWinnerRating).toBeLessThan(20);
    expect(even.newLoserRating).toBeGreaterThan(20);
    expect(20 - even.newWinnerRating).toBeCloseTo(even.newLoserRating - 20, 1);
  });
});

describe('isPowerOf2', () => {
  it('is correct above 2^31', () => {
    expect(isPowerOf2(2 ** 32 + 1)).toEqual(false);
    expect(isPowerOf2(2 ** 32)).toEqual(true);
    expect(isPowerOf2(2 ** 40)).toEqual(true);
    expect(isPowerOf2(2 ** 40 + 2 ** 39)).toEqual(false);
    expect(isPowerOf2(Number.MAX_SAFE_INTEGER)).toEqual(false);
    expect(isPowerOf2(2 ** 31)).toEqual(true);
    expect(isPowerOf2(6)).toEqual(false);
    expect(isPowerOf2(0)).toEqual(false);
  });
});

describe('genRatings', () => {
  it('refuses a rating range bound that is not a number', () => {
    const result: any = mocksEngine.generateParticipants({
      category: { ratingType: WTN, ratingAttributes: { range: ['40', '1'] } } as any,
      scaledParticipantsCount: 4,
      participantsCount: 4,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });
});

describe('rgbToHex', () => {
  it('returns undefined for a channel that is not an integer from 0 to 255', () => {
    expect(rgbToHex([256, 0, 0])).toBeUndefined();
    expect(rgbToHex([-1, 0, 0])).toBeUndefined();
    expect(rgbToHex([1.5, 0, 0])).toBeUndefined();
    expect(rgbToHex([255, 0, 16])).toEqual('ff0010');
  });
});

describe('tally perPlayer', () => {
  it('refuses a perPlayer below the matchUps a participant has counted', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 3, drawType: ROUND_ROBIN, eventType: SINGLES }],
      completeAllMatchUps: true,
    });
    tournamentEngine.setState(tournamentRecord);
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { drawIds: [drawId] } });

    let result: any = tournamentEngine.tallyParticipantResults({ matchUps, perPlayer: 1 });
    expect(result.error).toEqual(INVALID_VALUES);
    result = tournamentEngine.getParticipantResults({ matchUps, perPlayer: 1 });
    expect(result.error).toEqual(INVALID_VALUES);

    result = tournamentEngine.tallyParticipantResults({ matchUps, perPlayer: 2 });
    expect(result.error).toBeUndefined();
    const shares = Object.values(result.participantResults).map((r: any) => r.setsPct);
    expect(shares.every((share) => share <= 1)).toEqual(true);
  });
});

describe('ratings are stored as numbers', () => {
  it('a numeric-string rating, or rating accessor field, is written as a number without changing the caller item', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 1 },
    });
    tournamentEngine.setState(tournamentRecord);
    const participantId = tournamentRecord.participants![0].participantId;

    const scaleItem = { scaleType: RATING, eventType: SINGLES, scaleName: ELO, scaleValue: '70' };
    let result: any = tournamentEngine.setParticipantScaleItem({ participantId, scaleItem });
    expect(result.success).toEqual(true);
    expect(scaleItem.scaleValue).toEqual('70');
    let stored = readScaleItem(participantId, ELO);
    expect(stored.scaleValue).toBe(70);

    // the same value again is unchanged, and the result reports the stored number
    result = tournamentEngine.setParticipantScaleItem({ participantId, scaleItem });
    expect(result.info).toEqual(VALUE_UNCHANGED);
    expect(result.existingValue).toBe(70);

    const objectItem = {
      scaleValue: { wtnRating: '10.5', confidence: 80 },
      scaleType: RATING,
      eventType: SINGLES,
      scaleName: WTN,
    };
    result = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: [{ participantId, scaleItems: [objectItem] }],
    });
    expect(result.success).toEqual(true);
    expect(objectItem.scaleValue.wtnRating).toEqual('10.5');
    stored = readScaleItem(participantId, WTN);
    expect(stored.scaleValue).toEqual({ wtnRating: 10.5, confidence: 80 });

    // a non-numeric value is stored as it was
    result = tournamentEngine.setParticipantScaleItem({
      scaleItem: { ...scaleItem, scaleName: 'CUSTOM', scaleValue: 'A' },
      participantId,
    });
    expect(result.success).toEqual(true);
    expect(readScaleItem(participantId, 'CUSTOM').scaleValue).toEqual('A');
  });
});

/** the stored time item's value, read from the record rather than through a getter that may convert it */

function readScaleItem(participantId: string, scaleName: string) {
  const { participant }: any = tournamentEngine.findParticipant({ participantId });
  const itemType = ['SCALE', RATING, SINGLES, scaleName].join('.');
  const timeItem = participant.timeItems.filter((item) => item.itemType === itemType).at(-1);
  return { scaleValue: timeItem?.itemValue };
}
