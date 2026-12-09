import { isNumeric, randomInt, skewedDistribution } from '@Tools/math';
import { cityMocks, stateMocks, postalCodeMocks } from './address';
import { definedAttributes } from '@Tools/definedAttributes';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { generateRange, shuffleArray, shuffledPrefix } from '@Tools/arrays';
import { genParticipantId } from './genParticipantId';
import { generateAddress } from './generateAddress';
import { generatePersons } from './generatePersons';
import { isValidDateString } from '@Tools/dateTime';
import { countries } from '@Fixtures/countryData';
import { isObject } from '@Tools/objects';
import { nameMocks } from './nameMocks';
import { UUID } from '@Tools/UUID';

// constants and fixtures
import type { Participant, ParticipantRoleUnion, TimeItem } from '@Types/tournamentTypes';
import { ErrorType, INVALID_VALUES } from '@Constants/errorConditionConstants';
import defaultRatingsParameters from '@Fixtures/ratings/ratingsParameters';
import { DOUBLES_EVENT, SINGLES_EVENT } from '@Constants/eventConstants';
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import { RANKING, RATING, SCALE } from '@Constants/scaleConstants';
import type { GenerateParticipantsArgs } from '@Types/mocksTypes';
import { DOUBLES_MATCHUP } from '@Constants/matchUpTypes';
import { COMPETITOR } from '@Constants/participantRoles';
import { HydratedParticipant } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';

/** Extra 2,000-draw rounds for a narrow rating band before drawing within the band itself. */
const MAX_TOP_UP_ROUNDS = 25;

/** the persons each participant needs: one, two for a PAIR, a team's size for a TEAM, none for teams only */
function sideParticipantsCountOf({
  individualParticipants,
  teamSize,
  doubles,
  team,
}: {
  individualParticipants?: boolean;
  teamSize?: number;
  doubles: boolean;
  team: boolean;
}) {
  // a team-only competition enumerates no individuals at all, so no persons are generated for them
  const teamsOnly = !!team && individualParticipants === false;
  return teamsOnly ? 0 : (doubles && 2) || (team && (teamSize ?? 8)) || 1;
}

/** a [first, last] pair of ranking positions, as numbers: a numeric string concatenates when its bound is extended */
function isRankingRange(rankingRange: unknown): rankingRange is readonly [number, number] {
  return (
    Array.isArray(rankingRange) &&
    rankingRange.length === 2 &&
    rankingRange.every((r) => typeof r === 'number' && Number.isFinite(r))
  );
}

/** the persons a generation with these params draws */
export function individualParticipantsCountOf(params: GenerateParticipantsArgs): number {
  const { individualParticipants, participantsCount = 32, participantType, matchUpType, teamSize = 8 } = params;
  const doubles = participantType === PAIR || matchUpType === DOUBLES_MATCHUP;
  const team = participantType === TEAM || matchUpType === TEAM;
  return participantsCount * sideParticipantsCountOf({ individualParticipants, teamSize, doubles, team });
}

type GeneratedParticipants = {
  participants?: HydratedParticipant[];
  error?: ErrorType;
  info?: string;
};

/**
 * Participants generated with the caller's `uuids` used in order, one per participant generated, and the caller's
 * array left as it was. The pool the generation consumes is a copy, reversed: ids are taken from its end.
 */
export function generateParticipants(params: GenerateParticipantsArgs): GeneratedParticipants {
  return Array.isArray(params.uuids)
    ? generatePooledParticipants({ ...params, uuids: [...params.uuids].reverse() })
    : generatePooledParticipants(params);
}

/**
 * Participants whose ids are taken from the end of `uuids`, which is consumed: the tournament generators share one
 * pool across everything they generate, and each takes the next id from it.
 */
export function generatePooledParticipants(params: GenerateParticipantsArgs): GeneratedParticipants {
  let {
    scaledParticipantsCount, // number of participants to assign rankings/ratings
    rankingRange, // range of ranking positions to generate
  } = params;

  const {
    ratingsParameters = defaultRatingsParameters,
    valuesInstanceLimit,
    ratingsValues = [],
    consideredEndDate,
    consideredDate,
    categories,
    category,

    nationalityCodesCount,
    nationalityCodeType,
    nationalityCodes,

    // false generates TEAM participants that enumerate NO individuals — the shape of a
    // federation that publishes teams but no player detail. Ignored for PAIR, which is
    // defined by its individuals.
    individualParticipants: enumerateIndividuals,
    participantsCount = 32,
    participantType,
    teamSize = 8,
    personIds,
    idPrefix,
    uuids,

    personExtensions,
    addressProps,
    gendersCount, // used by mocksEngine; internally calculated
    matchUpType,
    personData,
    sex,

    participantRole: paramRole,

    inContext,
    withISO2,
    withIOC,

    scaleAllParticipants, // optional boolean
    random,
  } = params;

  // the role is stored as given: a profile may name one outside the factory's vocabulary
  const participantRole = (paramRole || COMPETITOR) as ParticipantRoleUnion;

  const doubles = participantType === PAIR || matchUpType === DOUBLES_MATCHUP;
  const team = participantType === TEAM || matchUpType === TEAM;

  if (
    rankingRange &&
    (!Array.isArray(rankingRange) || !rankingRange.every((r) => isNumeric(r)) || rankingRange.length !== 2)
  ) {
    rankingRange = undefined;
  }

  scaledParticipantsCount = scaleAllParticipants ? participantsCount : scaledParticipantsCount;
  const defaultRankingRange = 1000;
  const rankingUpperBound =
    scaledParticipantsCount && scaledParticipantsCount > defaultRankingRange
      ? scaledParticipantsCount
      : defaultRankingRange;
  // a new array: the caller's rankingRange is read, never incremented in place (it grew by one on
  // every reuse of the same profile: [1,2] -> [1,3] -> [1,4])
  rankingRange = rankingRange ? [rankingRange[0], rankingRange[1] + 1] : [1, rankingUpperBound + 1]; // upper bound exclusive below

  const sideParticipantsCount = sideParticipantsCountOf({
    individualParticipants: enumerateIndividuals,
    teamSize,
    doubles,
    team,
  });
  const individualParticipantsCount = participantsCount * sideParticipantsCount;

  const result = generatePersons({
    count: individualParticipantsCount,
    personExtensions,
    consideredEndDate,
    consideredDate,
    gendersCount,
    personData,
    category,
    random,
    sex,
  });
  if (result.error) return result;

  const { nationalityCodes: personNationalityCodes, persons: mockedPersons } = result;

  // generated arrays of rankings and ratings to be attached as scaleItems
  const doublesRankings: Record<string, number[]> = {},
    singlesRankings: Record<string, number[]> = {},
    singlesRatings: Record<string, unknown[]> = {},
    doublesRatings: Record<string, unknown[]> = {};

  const ratingCategories = [
    ...(isObject(category) ? [category] : []),
    ...(Array.isArray(categories) ? categories : []),
  ];
  for (const ratingCategory of ratingCategories) {
    const result = genRatings({
      category: ratingCategory,
      scaledParticipantsCount,
      ratingsParameters,
      participantType,
      ratingsValues,
      rankingRange,
      random,
    });
    if (result.error) return result;
    Object.assign(doublesRankings, result.doublesRankings);
    Object.assign(singlesRankings, result.singlesRankings);
    Object.assign(doublesRatings, result.doublesRatings);
    Object.assign(singlesRatings, result.singlesRatings);
  }

  const countryCodes = countries.filter((country) =>
    nationalityCodeType === 'IOC' ? country.ioc || country.iso : country.iso,
  );

  function getMin(count?: number) {
    // an absent count is returned as it is (its division was NaN, which no limit exceeds)
    if (count === undefined) return count;
    const instances = Math.ceil(individualParticipantsCount / count);
    if (valuesInstanceLimit && instances > valuesInstanceLimit)
      return Math.ceil(individualParticipantsCount / valuesInstanceLimit);
    return count;
  }

  const { postalCodesProfile, postalCodesCount, statesProfile, citiesProfile, citiesCount, statesCount } =
    addressProps ?? {};
  // a weight is how many participants take the value: a whole number of them, never negative
  const validWeights = (profile: unknown) =>
    !profile ||
    (typeof profile === 'object' &&
      Object.values(profile).every((count) => Number.isInteger(count) && (count as number) >= 0));
  if (![citiesProfile, statesProfile, postalCodesProfile].every(validWeights)) {
    return { error: INVALID_VALUES, info: 'address profile weights must be whole numbers of participants' };
  }

  // each profile's own weights: every lookup read statesProfile, so a citiesProfile alone threw and a
  // citiesProfile beside a statesProfile produced addresses with no city (M6, 2026-10-17)
  const valuesFromProfile = (profile: Record<string, number>) =>
    Object.keys(profile).flatMap((key) => generateRange(0, profile[key]).map(() => key));

  const cities =
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    (citiesProfile && valuesFromProfile(citiesProfile)) ||
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    addressProps?.cities ||
    cityMocks({
      count: citiesCount || individualParticipantsCount,
      participantsCount: individualParticipantsCount,
    }).cities;
  const states =
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    (statesProfile && valuesFromProfile(statesProfile)) ||
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    addressProps?.states ||
    stateMocks({
      count: statesCount || individualParticipantsCount,
      participantsCount: individualParticipantsCount,
    }).states;
  const postalCodes =
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    (postalCodesProfile && valuesFromProfile(postalCodesProfile)) ||
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    addressProps?.postalCodes ||
    postalCodeMocks({
      count: postalCodesCount || individualParticipantsCount,
      participantsCount: individualParticipantsCount,
    }).postalCodes;

  const addressValues = { cities, states, postalCodes };

  // valuesInstanceLimit caps how many participants share a code, so it raises nationalityCodesCount when the two
  // conflict: sliced to the count asked for, the codes ran out and most participants fell back to a random nationality
  const isoMin = getMin(nationalityCodesCount);
  const isoList = isoMin
    ? shuffleArray(countryCodes, random).slice(0, isoMin)
    : // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
      (nationalityCodes && countryCodes.filter((isoCountry) => nationalityCodes.includes(isoCountry.iso))) ||
      countryCodes;

  // the shuffled pool repeats the list once per value instance; only an entry per individual is read
  const countriesList = shuffledPrefix(
    Math.ceil(individualParticipantsCount / (isoMin || 1)) * isoList.length,
    individualParticipantsCount,
    (index) => isoList[index % isoList.length],
    random,
  );

  const teamNames = nameMocks({ count: participantsCount, random }).names;
  const participants = generateRange(0, participantsCount).flatMap((i) => {
    const individualParticipants = generateRange(0, sideParticipantsCount).map((j) => {
      const participantIndex = i * sideParticipantsCount + j;
      return generateIndividualParticipant(participantIndex);
    });

    const individualParticipantIds = individualParticipants.map((participant) => participant.participantId);

    const pairName = individualParticipants.map((i) => i.person.standardFamilyName).join('/');

    const participantType = doubles ? PAIR : TEAM;
    if (!doubles && !team) {
      // INDIVIDUAL participants have no group participant, so no id is taken from the pool for one; with no pool
      // left an id is still drawn, so a seeded stream continues exactly where it did
      if (!uuids?.length) genParticipantId({ participantType, index: i, idPrefix, random });
      return individualParticipants;
    }

    const groupParticipant: HydratedParticipant = {
      participantId: genParticipantId({
        participantType,
        index: i,
        idPrefix,
        random,
        uuids,
      }),
      participantName: doubles ? pairName : teamNames[i],
      participantRole,
      individualParticipantIds,
      participantType,
    };

    if (inContext) groupParticipant.individualParticipants = individualParticipants;

    return [groupParticipant, ...individualParticipants];
  });

  return { participants, ...SUCCESS };

  function generateIndividualParticipant(participantIndex: number) {
    const person = mockedPersons[participantIndex];
    const {
      nationalityCode: personNationalityCode,
      participantExtensions,
      participantTimeItems,
      extensions,
      firstName,
      birthDate,
      lastName,
      personId,
      sex,
    } = person ?? {};
    const standardGivenName = firstName || 'GivenName';
    const standardFamilyName = lastName || 'FamilyName';
    const participantName = `${standardGivenName} ${standardFamilyName}`;
    const country = countriesList[participantIndex];
    const nationalityCode =
      (personNationalityCodes?.length && personNationalityCode) ||
      (country && (nationalityCodeType === 'IOC' ? country.ioc || country.iso : country.iso || country.ioc)) ||
      personNationalityCode;

    if (countriesList?.length && !nationalityCode && !personNationalityCode) {
      pushGlobalLog({ method: 'generateParticipants', issue: 'invalid nationality code', participantIndex, country });
    }
    const address = generateAddress({
      ...addressValues,
      participantIndex,
      nationalityCode,
    });

    const participant = definedAttributes({
      participantId: genParticipantId({
        participantType: INDIVIDUAL,
        index: participantIndex,
        idPrefix,
        random,
        uuids,
      }),
      extensions: participantExtensions,
      timeItems: participantTimeItems,
      participantRole,
      participantType: INDIVIDUAL,
      participantName,
      person: {
        personId: personId || (personIds?.length && personIds[participantIndex]) || UUID(undefined, random),
        birthDate: isValidDateString(birthDate) ? birthDate : undefined,
        addresses: [address],
        standardFamilyName,
        standardGivenName,
        nationalityCode,
        extensions,
        sex,
      },
    });

    if (withIOC && nationalityCode) {
      const country = countries.find(({ iso }) => iso === nationalityCode);
      if (country?.ioc) participant.person.iocNationalityCode = country.ioc;
      if (country?.label) participant.person.countryName = country.label;
    }
    if (withISO2 && nationalityCode) {
      const country = countries.find(({ iso }) => iso === nationalityCode);
      if (country?.iso2) participant.person.iso2NationalityCode = country.iso2;
      if (country?.label) participant.person.countryName = country.label;
    }

    const processCategory = (category: RatingCategory) => {
      const scaleName = category.categoryName || category.ratingType || category.ageCategoryCode;
      // a category with no name, ratingType or code has no scales generated under it
      if (!scaleName) return;
      const singlesRanking = singlesRankings[scaleName]?.[participantIndex];
      const doublesRanking = doublesRankings[scaleName]?.[participantIndex];

      addScaleItem({
        scaleValue: singlesRanking,
        eventType: SINGLES_EVENT,
        scaleType: RANKING,
        participant,
        category,
      });
      addScaleItem({
        scaleValue: doublesRanking,
        eventType: DOUBLES_EVENT,
        scaleType: RANKING,
        participant,
        category,
      });

      const singlesRating = singlesRatings[scaleName]?.[participantIndex];
      const doublesRating = doublesRatings[scaleName]?.[participantIndex];

      addScaleItem({
        scaleValue: singlesRating,
        eventType: SINGLES_EVENT,
        scaleType: RATING,
        participant,
        category,
      });
      addScaleItem({
        scaleValue: doublesRating,
        eventType: DOUBLES_EVENT,
        scaleType: RATING,
        participant,
        category,
      });
    };

    if (Array.isArray(categories)) {
      categories.forEach((category) => processCategory(category));
    } else if (category) {
      processCategory(category);
    }

    return participant;
  }
}

function addScaleItem({
  scaleValue: itemValue,
  participant,
  eventType,
  scaleType,
  category,
}: {
  scaleValue: TimeItem['itemValue'];
  participant: Participant;
  eventType: string;
  scaleType: string;
  category: NonNullable<GenerateParticipantsArgs['category']>;
}) {
  // a rating is read, by eligibility and by DrawMatic, under its ratingType; a ranking or seeding belongs to
  // the category. Filed under a rating category's own name it was a rating nothing found: "Missing DUPR rating"
  const scaleName =
    (scaleType === RATING && category.ratingType) ||
    category.categoryName ||
    category.ratingType ||
    category.ageCategoryCode;
  const itemType = [SCALE, scaleType, eventType, scaleName].join('.');
  const timeItem = { itemValue, itemType };
  // zero is a rating; only a participant past the end of the generated values has none
  if (scaleName && itemValue != null) {
    participant.timeItems ??= [];
    participant.timeItems.push(timeItem);
  }
}

type GeneratedScales = {
  singlesRankings?: Record<string, number[]>;
  doublesRankings?: Record<string, number[]>;
  singlesRatings?: Record<string, unknown[]>;
  doublesRatings?: Record<string, unknown[]>;
  error?: ErrorType;
  info?: string;
};

/** A category the mocks rate or rank by. */
type RatingCategory = NonNullable<GenerateParticipantsArgs['category']>;

/** A rating's generation parameters (`ratingsParameters` fixture); the range is checked before it is drawn from. */
type RatingParameters = {
  attributes?: Record<string, unknown>;
  decimalsCount?: number;
  accessors?: string[];
  range?: unknown;
  step?: number;
};

type GenRatingsArgs = {
  ratingsParameters: Record<string, unknown>;
  scaledParticipantsCount?: number;
  rankingRange: readonly number[];
  participantType?: string;
  category: RatingCategory;
  ratingsValues: unknown[];
  random?: () => number;
};

function genRatings(params: GenRatingsArgs): GeneratedScales {
  const { category, scaledParticipantsCount, ratingsParameters, participantType, random, ratingsValues = [] } = params;
  // a category's own range is read as the top-level one is, both bounds included (the upper is exclusive below); one
  // that is not a [first, last] pair is refused rather than generating no rankings or the wrong ones
  if (category.rankingRange && !isRankingRange(category.rankingRange))
    return { error: INVALID_VALUES, info: 'a category rankingRange is a [first, last] pair of numbers' };
  const rankingRange = category.rankingRange
    ? [category.rankingRange[0], category.rankingRange[1] + 1]
    : params.rankingRange;
  const doublesRankings: Record<string, number[]> = {},
    singlesRankings: Record<string, number[]> = {},
    singlesRatings: Record<string, unknown[]> = {},
    doublesRatings: Record<string, unknown[]> = {};

  const { categoryName, ageCategoryCode, ratingType } = category;
  const scaleName = category.categoryName || category.ratingType || category.ageCategoryCode;
  const generatesDoubles = participantType === PAIR || participantType === TEAM;
  // a category with no name, ratingType or code has nothing to generate under
  if (!scaleName) return { singlesRankings, doublesRankings, singlesRatings, doublesRatings };

  if ((categoryName || ageCategoryCode) && !ratingType) {
    const [start, end] = rankingRange ?? [];
    singlesRankings[scaleName] = shuffleArray(generateRange(start, end), random).slice(
      0,
      scaledParticipantsCount ?? randomInt(20, 30, random),
    );

    if (generatesDoubles) {
      const [start, end] = rankingRange ?? [];
      doublesRankings[scaleName] = shuffleArray(generateRange(start, end), random).slice(
        0,
        scaledParticipantsCount ?? randomInt(20, 30, random),
      );
    }
  }

  if (ratingType && ratingsParameters[ratingType]) {
    // ratingAttributes allows selected attributes of ratingParameters to be overridden
    const { ratingMax, ratingMin, ratingAttributes } = category;

    // a definition is checked below: one without a numeric range is refused
    const ratingParameters: RatingParameters = {
      ...(ratingsParameters[ratingType] as RatingParameters),
      ...ratingAttributes,
    };

    const { attributes = {}, decimalsCount, accessors, range, step } = ratingParameters;

    const getAttributes = (attributes: Record<string, unknown>) => {
      const generatedAttributes: Record<string, unknown> = {};

      const attributeKeys = Object.keys(attributes ?? {});
      for (const attribute of attributeKeys) {
        const attributeValue = attributes[attribute];

        // a null attribute is a value like any other; only a generator object is drawn from its range, which every
        // generator's is by the time attributes are generated (one without a numeric range is refused below)
        if (isObject(attributeValue) && attributeValue.generator && isRange(attributeValue.range)) {
          const [min, max] = attributeValue.range.slice().sort((a: number, b: number) => a - b);

          generatedAttributes[attribute] = randomInt(min, max, random);
        } else {
          generatedAttributes[attribute] = attributeValue;
        }
      }

      return generatedAttributes;
    };

    // a definition is drawn from its range, as is each generated attribute: one without a numeric range is refused.
    // Bounds must be numbers: a numeric string compares as text ('10' < '9') and concatenates in the draw
    const isBound = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
    const isRange = (value: unknown): value is [number, number] =>
      Array.isArray(value) && value.length === 2 && value.every(isBound);
    const generatedAttributes = Object.values(attributes ?? {}).filter(
      (value) => isObject(value) && (value as { generator?: unknown }).generator,
    );
    if (!isRange(range) || !generatedAttributes.every((value) => isRange((value as { range?: unknown }).range)))
      return { error: INVALID_VALUES, info: `rating ${ratingType} needs a numeric [min, max] range` };

    const inverted = range[0] > range[1];
    const skew = inverted ? 2 : 0.7;
    const [min, max] = range.slice().sort((a: number, b: number) => a - b);
    // a bound of zero is a bound
    const inBand = (rating: number) =>
      (ratingMax == null || rating <= ratingMax) && (ratingMin == null || rating >= ratingMin);
    // overgenerate because filter and restricted range will impact final count
    const drawInBand = () =>
      generateRange(0, 2000)
        .map(() => skewedDistribution(min, max, skew, step, decimalsCount, random))
        .filter(inBand);
    const generateRatings = () => {
      const ratingsBucket = drawInBand();
      // zero scaled participants rates none; only an absent count draws a default
      const count = scaledParticipantsCount ?? randomInt(20, 30, random);
      // A band in the scale's thin tail can keep fewer than `count` of the 2,000 draws, and the participants past the
      // last kept value got no rating at all. Draw more until there are enough; a call that already had enough draws
      // exactly what it drew before.
      for (let round = 0; ratingsBucket.length < count && round < MAX_TOP_UP_ROUNDS; round++)
        ratingsBucket.push(...drawInBand());
      // A band the scale's distribution practically never reaches (DUPR 2.0-2.3 is ~5 standard deviations out) is
      // filled by the same skewed draw mapped onto the band itself, so every participant generated for it is rated.
      const bandMin = Math.max(min, ratingMin ?? min);
      const bandMax = Math.min(max, ratingMax ?? max);
      // bounded: a step coarser than the band can round every value out of it
      for (let attempt = 0; ratingsBucket.length < count && bandMin <= bandMax && attempt < count * 100; attempt++) {
        const rating = skewedDistribution(bandMin, bandMax, skew, step, decimalsCount, random);
        if (inBand(rating)) ratingsBucket.push(rating);
      }
      return ratingsBucket.slice(0, count).map((scaleValue) => {
        return !accessors
          ? scaleValue
          : Object.assign(
              {},
              ...accessors.map((accessor: string) => ({ [accessor]: scaleValue })),
              getAttributes(attributes),
            );
      });
    };

    const generatedRatings = generateRatings();
    singlesRatings[scaleName] = [...ratingsValues, ...generatedRatings];
    if (generatesDoubles) {
      doublesRatings[scaleName] = [...ratingsValues, ...generatedRatings];
    }
  }

  return { singlesRankings, doublesRankings, singlesRatings, doublesRatings };
}
