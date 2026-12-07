import type { generateDrawDefinition } from '@Generators/drawDefinitions/generateDrawDefinition/generateDrawDefinition';
import type {
  automatedPositioning,
  AutomatedPositioningConflicts,
  PositioningConflict,
} from '@Mutate/drawDefinitions/automatedPositioning';
import type { getParticipantMembership, ParticipantMembership } from '@Query/participants/getParticipantMembership';
import type { getLinkedTournamentIds, LinkedTournamentIds } from '@Query/tournaments/getLinkedTournamentIds';
import type { getCourtsAvailableAtPeriodStart } from '@Helpers/scheduling/getCourtsAvailableAtPeriodStart';
import type { applyLineUps } from '@Mutate/matchUps/lineUps/applyLineUps';
import type { HydratedParticipant } from '@Types/hydrated';
import type { LineUp, ResultType } from '@Types/factoryTypes';
import type {
  tallyParticipantResults,
  TallyReportEntry,
} from '@Query/matchUps/roundRobinTally/tallyParticipantResults';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// 8.0.0 declaration corrections: each now describes what it holds
export type DeclarationCorrections = [
  // the tally's report holds an object per ordering step, not strings
  Assert<Equal<ReturnType<typeof tallyParticipantResults>['report'], TallyReportEntry[] | undefined>>,
  // positioning's conflicts are counts keyed by the step, not an array
  Assert<Equal<ReturnType<typeof automatedPositioning>['conflicts'], AutomatedPositioningConflicts | undefined>>,
  // a draw's generation reports those counts as entries naming the structure, MAIN and qualifying apart
  Assert<Equal<ReturnType<typeof generateDrawDefinition>['conflicts'], PositioningConflict[] | undefined>>,
  Assert<Equal<ReturnType<typeof generateDrawDefinition>['qualifyingConflicts'], PositioningConflict[] | undefined>>,
  // applyLineUps takes one lineUp (an array of TeamCompetitors) per side
  Assert<Equal<Parameters<typeof applyLineUps>[0]['lineUps'], LineUp[]>>,
  // a membership list holds the grouping participants, not their ids
  Assert<Equal<ReturnType<typeof getParticipantMembership>, ResultType | ParticipantMembership>>,
  Assert<Equal<ParticipantMembership[string], HydratedParticipant[]>>,
  // linked tournament ids are a map keyed by tournamentId, not an array
  Assert<Equal<ReturnType<typeof getLinkedTournamentIds>['linkedTournamentIds'], LinkedTournamentIds | undefined>>,
  // the period-start booking filter is a list of booking types, not a boolean
  Assert<Equal<Parameters<typeof getCourtsAvailableAtPeriodStart>[0]['includeBookingTypes'], string[] | undefined>>,
];
