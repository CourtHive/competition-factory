import { modifyTournamentDetailNotice } from '@Mutate/tournaments/tournamentDetailNotice';
import { writeAppliedPolicies } from './writeAppliedPolicies';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { stampDefaultsIfAbsent } from '@Mutate/extensions/stampDefaults';
import { validateTallyPolicy } from '@Validators/validateTallyPolicy';
import { readRankingPolicyNumbers } from '@Query/scales/awardValue';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { POLICY_TYPE_RANKING_POINTS, POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import { PolicyDefinitions, TournamentRecords, ResultType } from '@Types/factoryTypes';
import { DrawDefinition, Event, Extension, Tournament } from '@Types/tournamentTypes';
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { isObject, isString } from '@Tools/objects';
import {
  DRAW_DEFINITION_NOT_FOUND,
  EXISTING_POLICY_TYPE,
  INVALID_VALUES,
  MISSING_POLICY_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import {
  DRAW_DEFINITION,
  EVENT,
  POLICY_DEFINITIONS,
  TOURNAMENT_RECORD,
  TOURNAMENT_RECORDS,
} from '@Constants/attributeConstants';

type AttachPoliciesArgs = {
  tournamentRecords?: TournamentRecords;
  policyDefinitions: PolicyDefinitions;
  drawDefinition?: DrawDefinition;
  tournamentRecord?: Tournament;
  allowReplacement?: boolean;
  tournamentId?: string;
  drawId?: string;
  event?: Event;
};

export function attachPolicies(params: AttachPoliciesArgs): ResultType & { applied?: string[] } {
  const checkParams = checkRequiredParameters(params, [
    {
      _anyOf: {
        [TOURNAMENT_RECORDS]: false,
        [TOURNAMENT_RECORD]: false,
        [DRAW_DEFINITION]: false,
        [EVENT]: false,
      },
      [POLICY_DEFINITIONS]: true,
    },
  ]);
  if (checkParams.error) return checkParams;
  // a drawId that resolves to no draw names no element: it fell through to every loaded record
  if (params.drawId && !params.drawDefinition) return { error: DRAW_DEFINITION_NOT_FOUND };
  const contentRefusal = policyContentRefusal(params.policyDefinitions);
  if (contentRefusal) return contentRefusal;

  const applied: string[] = [];

  const element =
    params.drawDefinition ??
    params.event ??
    ((params.tournamentId || !params.tournamentRecords) && params.tournamentRecord);

  if (element) {
    const plan = planPolicies(params, element);
    if (plan.error) return plan;
    element.extensions ??= [];
    const result = writeAppliedPolicies(element, plan.appliedPolicies);
    if (result.error) return result;
    applied.push(...plan.applied);
    // the record now says which policies it pins; the defaults stamp says what it relies on for the rest (a record
    // carries it from creation, so it is written only for a record that predates it)
    stampDefaultsIfAbsent(params.tournamentRecord);

    if (params.drawDefinition) {
      modifyDrawNotice({
        drawDefinition: params.drawDefinition,
        tournamentId: params.tournamentId,
      });
    } else if (params.event && params.tournamentRecord) {
      // Only a call that names its tournament is announced:
      // the mock generators attach policies to an event before it is added to any record.
      modifyEventNotice({
        tournamentId: params.tournamentRecord.tournamentId,
        event: params.event,
      });
    } else if (element === params.tournamentRecord) {
      modifyTournamentDetailNotice({
        tournamentRecord: element,
        detail: { extensions: element.extensions ?? [], appliedPolicies: element.appliedPolicies ?? null },
      });
    }
  } else if (params.tournamentRecords) {
    const tournamentIds = Object.keys(params.tournamentRecords);
    if (!tournamentIds.length) return { error: MISSING_TOURNAMENT_RECORD };
    // every record is checked before any is written: a record that holds a policy type skips that policy's checks, so
    // a later record could refuse a policy after an earlier one had taken the others (an error changes nothing)
    const { tournamentRecords } = params;
    const plans = tournamentIds.map((tournamentId) => planPolicies(params, tournamentRecords[tournamentId]));
    // a record that already holds every policy given takes none, and the others still take theirs
    const refusal = plans.find((plan) => plan.error && plan.error !== EXISTING_POLICY_TYPE);
    if (refusal) return refusal;
    for (const [index, tournamentId] of tournamentIds.entries()) {
      const tournamentRecord = tournamentRecords[tournamentId];
      const plan = plans[index];
      if (plan.error || !plan.applied.length) continue;
      tournamentRecord.extensions ??= [];
      const result = writeAppliedPolicies(tournamentRecord, plan.appliedPolicies);
      if (result.error) return result;
      applied.push(...plan.applied);
      stampDefaultsIfAbsent(tournamentRecord);
      modifyTournamentDetailNotice({
        tournamentRecord,
        detail: {
          extensions: tournamentRecord.extensions ?? [],
          appliedPolicies: tournamentRecord.appliedPolicies ?? null,
        },
      });
    }
  } else {
    return { error: MISSING_TOURNAMENT_RECORD };
  }

  return !applied.length ? { error: EXISTING_POLICY_TYPE } : { ...SUCCESS, applied };
}

/**
 * A policy whose content its readers refuse, refused before anything is written: a round robin tally policy that does
 * not validate, and a ranking policy whose numbers cannot all be read (every points query would refuse it, so attached
 * it could never be read).
 */
function policyContentRefusal(policyDefinitions: PolicyDefinitions): ResultType | undefined {
  const tallyValidation = validateTallyPolicy({ tallyPolicy: policyDefinitions?.[POLICY_TYPE_ROUND_ROBIN_TALLY] });
  if (tallyValidation.error) return tallyValidation;
  const { unreadable } = readRankingPolicyNumbers(policyDefinitions?.[POLICY_TYPE_RANKING_POINTS]);
  return unreadable ? { error: INVALID_VALUES, info: unreadable } : undefined;
}

/**
 * The ELEMENT's own policies, never the merged tournament + event + draw view (reading it was a bug). Reading the
 * merged view wrote every inherited policy onto the element with the one attached, and let a policy inherited from
 * the tournament refuse a draw- or event-level attach (EXISTING_POLICY_TYPE). Only a policy already attached to this
 * element refuses, unless `allowReplacement`; one attached here overrides an inherited one, as readers resolve it.
 */
function ownAppliedPolicies(element?: {
  appliedPolicies?: PolicyDefinitions;
  extensions?: Extension[];
}): PolicyDefinitions {
  const value =
    element?.appliedPolicies ?? element?.extensions?.find((extension) => extension?.name === APPLIED_POLICIES)?.value;
  return value ? makeDeepCopy(value, false, true) : {};
}

type PolicyPlan = ResultType & { appliedPolicies: PolicyDefinitions; applied: string[] };

/**
 * What attaching the policies would leave on the element, or the refusal, written nowhere: every check runs before the
 * first write (`writePolicies`), so a refusal leaves the element as it was.
 */
function planPolicies(
  params: { policyDefinitions: Record<string, unknown>; allowReplacement?: boolean },
  element: Parameters<typeof ownAppliedPolicies>[0],
): PolicyPlan {
  const appliedPolicies: Record<string, unknown> = ownAppliedPolicies(element);
  const applied: string[] = [];

  const policyTypes = Object.keys(params.policyDefinitions);
  if (!policyTypes.length) return { error: MISSING_POLICY_DEFINITION, appliedPolicies, applied };

  for (const policyType of policyTypes) {
    if (!appliedPolicies[policyType] || params.allowReplacement) {
      const policy = params.policyDefinitions[policyType];
      if (!policy) continue;
      if (!isObject(policy)) return { error: INVALID_VALUES, appliedPolicies, applied };
      const { policyName, ...values } = policy;
      // an attribute whose value is undefined is not counted: it is not stored, so a policy holding only such
      // attributes would read back as its name alone, which this check refuses
      const defined = Object.values(values).some((value) => value !== undefined);
      if (!defined || (policyName && !isString(policyName))) return { error: INVALID_VALUES, appliedPolicies, applied };
      // a pinned policy keeps its provenance: `policyName` and `policyVersion` are stored with the value, as given
      if (policy.policyVersion !== undefined && !isString(policy.policyVersion))
        return { error: INVALID_VALUES, appliedPolicies, applied };
      // stored as a copy: a later edit to the caller's policy object does not change the attached policy
      appliedPolicies[policyType] = makeDeepCopy(policy, false, true);
      applied.push(policyType);
    }
  }

  return applied.length ? { appliedPolicies, applied } : { error: EXISTING_POLICY_TYPE, appliedPolicies, applied };
}
