import { setDelegatedOutcome as setDelegated } from './matchUpGovernor/setDelegatedOutcome';

// types
import type { DelegatedOutcome, DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';

type SetDelegatedOutcomeArgs = {
  /** the outcome to store as it is given; with only `score.sets`, the side score strings are derived */
  outcome: DelegatedOutcome;
  drawDefinition?: DrawDefinition;
  tournamentRecord?: Tournament;
  disableNotice?: boolean;
  matchUpId?: string;
  matchUp?: MatchUp;
  event?: Event;
};

// the declared request; the implementation passes its keys on as the caller gave them
export function setDelegatedOutcome(params: SetDelegatedOutcomeArgs): ReturnType<typeof setDelegated>;
// eslint-disable-next-line no-redeclare -- overload implementation
export function setDelegatedOutcome(params: SetDelegatedOutcomeArgs) {
  return setDelegated(params);
}
