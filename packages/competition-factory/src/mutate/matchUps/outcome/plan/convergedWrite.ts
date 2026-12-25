import { blankScore } from '@Mutate/matchUps/outcome/plan/planShared';
import { producedTargetOps } from './producedTarget';

// constants and types
import type { DrawDefinition, MatchUpStatusUnion, SideExitProvenance } from '@Types/tournamentTypes';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import type { LandingView, OutcomeView } from '../types';
import type { ProducedTarget } from './producedTarget';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ByeChain } from './byeChain';
import type { OutcomeOp } from '../ops';

/** what a produced convergence reads beyond its view: the draw, the landing's view on the cursor, and the program before it */
export type ConvergedContext = { drawDefinition?: DrawDefinition; landing?: LandingView; prefix?: OutcomeOp[] };

export type ConvergedWrite = {
  landing: HydratedMatchUp;
  matchUpStatus: MatchUpStatusUnion;
  /** where the converged double exit produces in turn: none from a final */
  onward?: ProducedTarget;
  /** the onward matchUp's loser seat, which its produced exit leaves unfillable: a BYE and its chain */
  onwardBye?: ByeChain;
  /** what is merged beside the provenance standing there */
  provenance?: SideExitProvenance;
  /** a re-entered landing's loser link, served before it produces on (DEA:316 before :417) */
  reentered?: OutcomeOp[];
};

export function convergedWrite(view: OutcomeView, planned: ConvergedWrite): OutcomeOp[] {
  const { landing, matchUpStatus, provenance, onward, onwardBye } = planned;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId: landing.matchUpId,
      matchUpStatus,
      removesWinningSide: true,
      ...(matchUpStatus === DOUBLE_WALKOVER ? { resetsScore: true, score: blankScore() } : {}),
    },
    ...(provenance ? [{ op: 'mergeSideExitProvenance' as const, matchUpId: landing.matchUpId, provenance }] : []),
    { op: 'stampUpdatedAt', entity: 'matchUp', id: landing.matchUpId },
    ...(planned.reentered ?? []),
    // the onward matchUp's unfillable seat is served before its produced exit is written (`conditionallyAdvanceDrawPosition`)
    ...(onwardBye ? [...onwardBye.assigns, ...onwardBye.writes] : []),
    ...(onward ? producedTargetOps(view, onward, landing.matchUpId, matchUpStatus) : []),
  ];
}
