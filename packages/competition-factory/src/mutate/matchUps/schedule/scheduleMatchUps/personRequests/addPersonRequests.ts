import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getPersonRequests } from '@Query/matchUps/scheduling/getPersonRequests';
import { checkNewPersonRequests, mergePersonRequests } from './mergePersonRequests';
import { savePersonRequests } from './savePersonRequests';

// constants and types
import { ARRAY, INVALID, OF_TYPE, PERSON_ID, TOURNAMENT_RECORDS } from '@Constants/attributeConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { TournamentRecords } from '@Types/factoryTypes';
import type { ClockRequest } from './canonicalRequest';

type AddPersonRequestsArgs = {
  tournamentRecords: TournamentRecords;
  requests: ClockRequest[];
  personId: string;
};
export function addPersonRequests(params: AddPersonRequestsArgs) {
  const { tournamentRecords, personId, requests } = params;
  const paramsCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORDS]: true, [PERSON_ID]: true },
    { requests: true, [OF_TYPE]: ARRAY, [INVALID]: INVALID_VALUES },
  ]);
  if (paramsCheck.error) return paramsCheck;

  // a refused request refuses the call, with its reason, before anything is stored
  const checked = checkNewPersonRequests({ personId, requests });
  if (checked.error) return { error: checked.error, info: checked.info };

  const { personRequests } = getPersonRequests({ tournamentRecords });

  const { mergeCount } = mergePersonRequests({
    personRequests,
    personId,
    requests,
  });

  if (mergeCount && personRequests) {
    return savePersonRequests({ tournamentRecords, personRequests });
  } else {
    return { error: INVALID_VALUES };
  }
}
