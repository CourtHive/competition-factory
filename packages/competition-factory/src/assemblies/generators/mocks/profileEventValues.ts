import { eventTypeRefusal, isEventType } from '@Validators/eventTypeRefusal';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { normalizeGender } from '@Helpers/coercedGender';
import {
  isCategoryType,
  isSurfaceCategory,
  isTournamentLevel,
  eventVocabularyRefusal,
} from '@Validators/eventVocabularyRefusal';

// constants and types
import type { EventTypeUnion, GenderUnion, SurfaceCategoryUnion, TieFormat } from '@Types/tournamentTypes';
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import type { Category, TournamentLevelUnion } from '@Types/tournamentTypes';
import type { MockEventProfile } from '@Types/mocksTypes';
import { GenderEnum } from '@Types/tournamentTypes';

type ProfileCategory = NonNullable<MockEventProfile['category']>;
/** a profile's category whose type, when it has one, is a CategoryEnum member: the same object, as a Category */
export type EventCategory = ProfileCategory & Category;

type ProfileValues = {
  category?: ProfileCategory;
  surfaceCategory?: string;
  eventLevel?: string;
  eventType?: string;
  gender?: string;
};

export type EventValues = {
  surfaceCategory?: SurfaceCategoryUnion;
  eventLevel?: TournamentLevelUnion;
  eventType?: EventTypeUnion;
  category?: EventCategory;
  gender?: GenderUnion;
};

type Refusal = { error: ErrorType; context?: Record<string, unknown>; info?: unknown };

const GENDERS: readonly string[] = Object.values(GenderEnum);
const isGender = (gender: unknown): gender is GenderUnion => typeof gender === 'string' && GENDERS.includes(gender);

const isEventCategory = (category: ProfileCategory): category is EventCategory =>
  category.type === undefined || isCategoryType(category.type);

/**
 * A profile's event values, each refused as addEvent refuses it (an eventType outside EventTypeEnum, a category type,
 * surfaceCategory or eventLevel outside its vocabulary) and otherwise narrowed to the Event's types. A gender outside
 * the gender vocabulary is refused. The category is
 * the profile's own object, narrowed, not a copy: the mocks name it once its participants are generated.
 */
export function profileEventValues(profile: ProfileValues): { values?: EventValues } & Partial<Refusal> {
  const typeRefusal = eventTypeRefusal(profile.eventType);
  if (typeRefusal) return typeRefusal;
  const vocabularyRefusal = eventVocabularyRefusal(profile);
  if (vocabularyRefusal) return vocabularyRefusal;

  const { category, surfaceCategory, eventLevel, eventType } = profile;
  // a gender in the vocabulary (codes included) is kept as given, as it always was; another spelling of one is its
  // canonical form, as addEvent stores it
  const gender: unknown =
    profile.gender === undefined || isGender(profile.gender) ? profile.gender : normalizeGender(profile.gender);
  if (gender !== undefined && !isGender(gender)) return { error: INVALID_VALUES, context: { gender: profile.gender } };

  // each value was refused above unless it is absent or in its vocabulary: these narrow, they do not change it
  return {
    values: {
      surfaceCategory: isSurfaceCategory(surfaceCategory) ? surfaceCategory : undefined,
      eventLevel: isTournamentLevel(eventLevel) ? eventLevel : undefined,
      category: category && isEventCategory(category) ? category : undefined,
      eventType: isEventType(eventType) ? eventType : undefined,
      gender,
    },
  };
}

/**
 * A profile's tieFormat, validated as addEvent validates one it is given (before collectionIds are minted, with the
 * value rules a save enforces), and refused with that validation's error.
 */
export function profileTieFormat(
  tieFormat: MockEventProfile['tieFormat'],
): { tieFormat?: TieFormat } & Partial<Refusal> {
  if (tieFormat === undefined) return {};
  const result = validateTieFormat({ checkCollectionIds: false, enforceValues: true, tieFormat });
  if (result.error) return { error: result.error, context: result.context, info: result.info };
  // validated immediately above as a TieFormat, exactly as addEvent's checkTieFormat validates it
  return { tieFormat: tieFormat as TieFormat };
}
