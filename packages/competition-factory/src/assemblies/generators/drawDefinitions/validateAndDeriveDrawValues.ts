import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { getAllowedDrawTypes } from '@Query/tournaments/allowedTypes';
import { checkValidEntries } from '@Query/entries/checkValidEntries';
import { decorateResult } from '@Functions/global/decorateResult';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { getDrawTypeCoercion } from './getDrawTypeCoercion';
import { getCoercedDrawType } from './getCoercedDrawType';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { ensureInt } from '@Tools/ensureInt';
import { nextPowerOf2 } from '@Tools/math';

// constants and types
import { POLICY_TYPE_MATCHUP_ACTIONS, POLICY_TYPE_SEEDING } from '@Constants/policyConstants';
import { INVALID_DRAW_TYPE, MISSING_DRAW_SIZE } from '@Constants/errorConditionConstants';
import { DIRECT_ACCEPTANCE, QUALIFIER, STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import POLICY_SEEDING_DEFAULT from '@Fixtures/policies/POLICY_SEEDING_DEFAULT';
import type {
  GenerateDrawDefinitionArgs,
  PolicyDefinitions,
  PolicySeedingProfile,
  ResultType,
} from '@Types/factoryTypes';
import type { DrawTypeUnion, Entry, SeedingProfileUnion } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  AD_HOC,
  DOUBLE_ELIMINATION,
  FEED_IN,
  MAIN,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  SWISS,
} from '@Constants/drawDefinitionConstants';

type DrawValidationArgs = GenerateDrawDefinitionArgs &
  Pick<Parameters<typeof checkValidEntries>[0], 'participants' | 'participantMap'> & { eventEntries: Entry[] };

export function validateAndDeriveDrawValues(params: DrawValidationArgs): ResultType & {
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  drawType?: DrawTypeUnion;
  enforceGender?: boolean;
  // an explicit or policy profile is an object; the legacy form is a bare positioning string
  seedingProfile?: PolicySeedingProfile | SeedingProfileUnion;
  drawSize?: number;
} {
  const stack = 'validateAndDeriveDrawValues';
  const { appliedPolicies, policyDefinitions } = getPolicies(params);
  const enforceGender = getEnforceGender({ ...params, policyDefinitions, appliedPolicies });
  const consideredEntries = getConsideredEntries(params);

  const entriesAreValid = checkEntriesAreValid({ ...params, consideredEntries, appliedPolicies });
  if (entriesAreValid?.error) return decorateResult({ result: entriesAreValid, stack });

  const derivedDrawSize = getDerivedDrawSize({ ...params, consideredEntries });
  const drawTypeResult = getDrawType({ ...params, appliedPolicies, policyDefinitions, drawSize: derivedDrawSize });
  if (drawTypeResult.error) return decorateResult({ result: drawTypeResult, stack });
  const drawType: DrawTypeUnion | undefined = drawTypeResult.drawType;
  // a draw coerced to SINGLE_ELIMINATION has its drawSize rounded up to a power of 2
  const drawSize = drawTypeResult.drawSize ?? derivedDrawSize;

  // with neither a size nor entries to derive one from, only an ad hoc draw or a draw whose MAIN waits on its
  // qualifying can be generated
  const awaitsQualifying = !!params.qualifyingOnly || !!params.qualifyingProfiles?.length;
  const sizeMissing = drawSize === undefined ? !awaitsQualifying : Number.isNaN(drawSize);
  if (sizeMissing && !isAdHocType(drawType)) {
    return decorateResult({
      result: { error: MISSING_DRAW_SIZE },
      stack,
    });
  }

  const seedingPolicy = policyDefinitions?.[POLICY_TYPE_SEEDING] ?? appliedPolicies?.[POLICY_TYPE_SEEDING];
  // a policy profile is an object or a bare positioning string, which holds no per-drawType profiles
  const policySeedingProfile = seedingPolicy?.seedingProfile;
  const seedingProfile =
    params.seedingProfile ??
    (policySeedingProfile && typeof policySeedingProfile === 'object'
      ? policySeedingProfile.drawTypes?.[(drawType ?? '') as DrawTypeUnion]
      : undefined) ??
    policySeedingProfile;

  // extend policyDefinitions only if a seedingProfile was specified in params
  if (params.seedingProfile) {
    policyDefinitions[POLICY_TYPE_SEEDING] ??= {
      ...POLICY_SEEDING_DEFAULT[POLICY_TYPE_SEEDING],
    };
    policyDefinitions[POLICY_TYPE_SEEDING].seedingProfile = seedingProfile;
  }

  const drawTypeAllowed = checkDrawTypeIsAllowed({ ...params, drawType });
  if (drawTypeAllowed?.error) return decorateResult({ result: drawTypeAllowed, stack });

  return { drawSize, drawType, enforceGender, seedingProfile, appliedPolicies, policyDefinitions };
}

function getDrawType(
  params: Pick<
    GenerateDrawDefinitionArgs,
    'policyDefinitions' | 'appliedPolicies' | 'drawType' | 'drawTypeCoercion' | 'enforceMinimumDrawSize'
  > & { drawSize?: number },
): ResultType & { drawType?: DrawTypeUnion; drawSize?: number } {
  const { policyDefinitions, appliedPolicies, enforceMinimumDrawSize = true, drawSize } = params;
  const drawTypeCoercion =
    params.drawTypeCoercion ??
    getDrawTypeCoercion({
      drawType: params.drawType,
      policyDefinitions,
      appliedPolicies,
    });

  const coercedDrawType = getCoercedDrawType({
    drawType: params.drawType,
    enforceMinimumDrawSize,
    drawTypeCoercion,
    drawSize,
  });
  if (coercedDrawType.error) return coercedDrawType;
  return { drawType: coercedDrawType.drawType, drawSize: coercedDrawType.drawSize };
}

export function getFilteredEntries(entries?: Entry[]) {
  // an entry with no status is a direct acceptance, as it is everywhere else entries are read
  return entries?.filter((entry) =>
    [...STRUCTURE_SELECTED_STATUSES, QUALIFIER].includes(entry.entryStatus ?? DIRECT_ACCEPTANCE),
  );
}
function getConsideredEntries({
  considerEventEntries = true,
  drawEntries,
  eventEntries,
  qualifyingOnly,
}: Pick<DrawValidationArgs, 'considerEventEntries' | 'drawEntries' | 'eventEntries' | 'qualifyingOnly'>) {
  return (
    (qualifyingOnly && []) ||
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- the qualifying-only test can be false, in which case selection continues
    getFilteredEntries(drawEntries) ||
    (considerEventEntries ? eventEntries : [])
  ).filter(({ entryStage }) => !entryStage || entryStage === MAIN);
}

function getPolicies(
  params: Pick<DrawValidationArgs, 'tournamentRecord' | 'event' | 'appliedPolicies' | 'policyDefinitions'>,
) {
  const { tournamentRecord, event } = params;
  const appliedPolicies = {
    ...params?.appliedPolicies,
    ...getAppliedPolicies({
      tournamentRecord,
      event,
    }).appliedPolicies,
  };

  const policyDefinitions = makeDeepCopy(params.policyDefinitions ?? {}, false, true);
  return { appliedPolicies, policyDefinitions };
}

function getEnforceGender({
  enforceGender,
  policyDefinitions,
  appliedPolicies,
}: Pick<DrawValidationArgs, 'enforceGender' | 'policyDefinitions' | 'appliedPolicies'>) {
  return (
    enforceGender ??
    policyDefinitions?.[POLICY_TYPE_MATCHUP_ACTIONS]?.participants?.enforceGender ??
    appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS]?.participants?.enforceGender
  );
}

function checkEntriesAreValid(params: Parameters<typeof checkValidEntries>[0]) {
  const { consideredEntries, appliedPolicies, policyDefinitions, enforceGender, participantMap, participants, event } =
    params;
  // entries participantTypes must correspond with eventType
  // this is only possible if the event is provided
  return (
    event &&
    participants &&
    checkValidEntries({
      consideredEntries,
      policyDefinitions,
      appliedPolicies,
      participantMap,
      enforceGender,
      participants,
      event,
    })
  );
}

function getDerivedDrawSize(
  params: Pick<DrawValidationArgs, 'drawSize' | 'drawType'> & { consideredEntries: Entry[] },
): number | undefined {
  const derivedDrawSize =
    !params.drawSize &&
    params.consideredEntries.length &&
    ![AD_HOC, DOUBLE_ELIMINATION, FEED_IN, ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF, SWISS].includes(
      params.drawType ?? '',
    ) &&
    nextPowerOf2(params.consideredEntries.length);

  // an explicit drawSize is coerced to an integer; with neither a size nor entries the size is undefined
  if (derivedDrawSize) return derivedDrawSize;
  return params.drawSize == null ? undefined : ensureInt(params.drawSize);
}

function checkDrawTypeIsAllowed(
  params: Pick<DrawValidationArgs, 'tournamentRecord' | 'event' | 'ignoreAllowedDrawTypes'> & {
    drawType?: DrawTypeUnion;
  },
) {
  const { tournamentRecord, event, ignoreAllowedDrawTypes, drawType } = params;
  const allowedDrawTypes =
    !ignoreAllowedDrawTypes &&
    tournamentRecord &&
    getAllowedDrawTypes({
      tournamentRecord,
      categoryType: event?.category?.categoryType,
      categoryName: event?.category?.categoryName,
    });
  // each allowed entry is a rule naming its drawType for the categories it selects
  const allowedTypes = Array.isArray(allowedDrawTypes) ? allowedDrawTypes.map((rule) => rule?.drawType) : [];
  if (allowedTypes.length && !allowedTypes.includes(drawType)) {
    return { error: INVALID_DRAW_TYPE };
  }

  return { ...SUCCESS };
}
