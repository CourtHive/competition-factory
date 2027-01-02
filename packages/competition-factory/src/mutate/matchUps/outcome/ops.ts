import { writeAssignmentResults } from '@Mutate/drawDefinitions/matchUpGovernor/updateAssignmentParticipantResults';
import { dropStaleStatusReasons, writeStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { setMatchUpDrawPositions } from '@Mutate/matchUps/drawPositions/setMatchUpDrawPositions';
import { deleteScheduleAttributes } from '@Mutate/matchUps/schedule/deleteScheduleAttributes';
import { exchangeMatchUpPositions } from '@Mutate/matchUps/drawPositions/swapWinnerLoser';
import type { CallStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { commitAssignedLineUp } from '@Mutate/matchUps/lineUps/commitAssignedLineUp';
import { getSeatedSideNumber } from '@Mutate/matchUps/lineUps/getSeatedSideNumber';
import { dropInheritedTieFormat } from '@Mutate/matchUps/score/inheritsTieFormat';
import { dropLegacyStatusCodes } from '@Helpers/drawTopology/legacyStatusCodes';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { getCapturedStamps } from '@Global/state/globalState';
import { plannedProvenanceRefusal } from './provenanceWrite';
import { isDrawPosition } from '@Validators/isDrawPosition';
import { omitDerivedScore } from './noScoreSubmitted';
import { writeExitScoreLines } from './exitScoreLines';
import { isAnyExit } from '@Validators/isExit';
import { cloneData } from '@Tools/cloneState';
import { nowIso } from '@Tools/clock';
import {
  clearResult,
  omitUnsetLineUps,
  omitUnsetResultFields,
  removeResult,
  restoreUnplayedDualSides,
} from '@Mutate/matchUps/score/clearResult';
import {
  mergeSideExitProvenance,
  setSideExitProvenance,
  blankSideExitCode,
  clearResolvedSideExitProvenance,
  clearSideExitProvenance,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import {
  applyScoredTime,
  dualFirstScoredTime,
  dualHeldOwnResult,
  entersOwnDualResult,
  hasStaleDualScoredTime,
  lastLineScoredTime,
  scoredTimeAction,
  storedResult,
} from '@Mutate/matchUps/matchUpStatus/reconcileScoredTimes';

// constants and types
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { completedMatchUpStatuses, BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
import { TEAM } from '@Constants/eventConstants';
import type { Recording } from './recording';
import type {
  DrawDefinition,
  MatchUp,
  MatchUpSchedule,
  MatchUpStatusUnion,
  PositionAssignment,
  Score,
  SeedAssignment,
  SideExitProvenance,
  Structure,
  TallyResult,
  TeamCompetitor,
} from '@Types/tournamentTypes';

/**
 * The outcome pipeline, v2: the ops a plan is made of, and the one reducer that folds them (executor plan § 3.3).
 *
 * An op says what a stored object holds once the call has written. The vocabulary is closed and is what the spec and
 * a port share. The REDUCER folds each op into a stored-shape draw: the overlay, the `differential` shadow apply and
 * apply itself all use it, so what a plan says and what lands are one thing.
 *
 * The reducer decides nothing: it does not branch on draw state and raises no refusals. Whether an op is the right
 * one is the planner's question; the allowlist (`plan.ts`) admits only shapes whose every write is an op here.
 *
 * The first ops hold the result of the matchUp and the stamps: what a call that touches only its own
 * matchUp writes (measured 2026-10-24: status, score, winner, codes, `schedule.scoredTime`, and `updatedAt`).
 *
 * A match notice stamps the match, the draw and the top-level structure that owns the match. Each
 * entity is stamped once per captured call. The shadow compares all of these stamps by value.
 */
export type OutcomeOp =
  | {
      op: 'setMatchUpResult';
      processCodes?: string[];
      /** A skipped score write only drops unset fields. It must leave an older score object intact. */
      omitUndefinedResultKeys?: true | 'keepScore';
      /**
       * v1 gives this result its scored time in its last pass (`reconcileScoredTimes`), after the origin written beside
       * it: the time lands at the matchUp's stamp
       */
      timedAtStamp?: true;
      /** The submitted call explicitly removes the result. A temporary undecided projection keeps its score. */
      clearsResult?: true;
      /** The source writer clears the result first: to be played, a blank score, no winner, format or exit origin. */
      resetsScore?: true;
      /** An onward BYE placement creates the own score key before the subsequent result reset. */
      initializesScore?: true;
      /** The source writer removes the winner. */
      removesWinningSide?: true;
      /**
       * the call's own reasons, on the call's own matchUp: written from the status and winner this op leaves
       * (`writeStatusReasons`, as v1's `modifyMatchUpScore` writes them)
       */
      statusReasons?: CallStatusReasons;
      /** A carried exit brings the source's reason to the participant's side at this landing. */
      carriedReason?: { sideNumber: 1 | 2; code: string };
      /** The reasons of the exits standing here, in place of what the matchUp holds. */
      sideReasons?: Record<number, string>;
      /** The pending produced exit lost its winner key in the settle pass after a retained BYE relay. */
      deletesWinningSide?: true;
      /** Settle restores the retained carrier origin and removes its old winner before replaying the result. */
      replaysCarriedExit?: true;
      /** The unlinked qualifying-final removal returns an own undefined qualifierRemoved field. */
      returnsQualifierRemoved?: true;
      /** A correction affects a finishing position that feeds another structure. */
      connectedStructures?: true;
      /** The line returns the existing manual score on routes that report the dual. */
      manualDualId?: string;
      exitScoreLines?: string[] | null;
      /** The dual's score is reported rather than switched off: every line's call returns it. */
      reportsDualScore?: true;
      /** A relabel first withdraws the existing carry, clearing provenance, codes and winner before re-entry. */
      withdrawsCarry?: true;
      /** A withdrawn award reopens this dual after the departing teams have left their seats. */
      restoreDualSides?: true;
      matchUpId: string;
      matchUpStatus: MatchUpStatusUnion;
      winningSide?: 1 | 2;
      score?: Score;
      /** a new format; absent keeps the one the matchUp stores */
      matchUpFormat?: string;
      /** the retained origin and all its onward consequences are explicitly planned */
      retainedExitPlanned?: true;
      /** The source relabel preserves the loser's supported claim. No new carry enters settlement. */
      keepsLoserClaim?: true;
      /**
       * the exit standing in the matchUp awarded to an arriving loser inside v1's `assignDrawPosition` (C29): written with no
       * direction, so nothing propagates from it
       */
      awardsStandingExit?: true;
      /**
       * a carry v1's settle pass writes after the call's own results are announced in context (an awarded waiting
       * exit's loser carrying it across their link): its in-context notice follows theirs
       */
      settlesAfterAwards?: true;
      /**
       * false where v1 writes the result with neither the tournament nor the event (a produced exit recorded beside a BYE
       * and carried on, `stampExitOnByeHeldLoserTarget`, `carryExitOnward`): the notice names neither, and the matchUp in
       * context is read without the tournament
       */
      announcesContext?: false;
      /** A later actual score writer restores event/tournament identity after a quiet unwind (certified relay). */
      restoresNoticeIdentity?: true;
      /**
       * true where v1's notice names the tournament and the event but the matchUp it defers in context is read without
       * the tournament: a produced exit landed past a BYE-held matchUp beyond the first (`carryExitOnward`)
       */
      inContextBare?: true;
      /**
       * the writer v1's notice names where a settle pass makes the write: a carry withdrawn off the loser's matchUp by a
       * relabel, whose last emission is `reconcileScoredTimes` taking its `scoredTime`; a convergence an unwind
       * dissolved, written again as it stands by `settleRederivedDoubleExits` after the call's own write;
       * a produced exit awarded on placement (`assignMatchUpDrawPosition`, without an in-context notice), or its stale
       * relay copy reset by `withdrawProducedExits`; an empty final reservation's `advanceWinner` notice does not
       * defer another score callback
       */
      announcedAs?:
        | 'reconcileScoredTimes'
        | 'settleRederivedDoubleExit'
        | 'assignMatchUpDrawPosition'
        | 'withdrawProducedExits'
        | 'advanceWinner';
      /**
       * a TEAM dual's write after its line's result, `updateTieMatchUpScore`'s: the sides it ensures and the
       * tieFormat it copies on, each present only where it changes the stored value. v1 returns the write as the
       * call's `tieMatchUpResult`, but for a line's result removed or a line cleared (`unreturned`: v1's
       * `removeDirectedParticipants` returns none, nor its clear of a line still to be played)
       */
      dualTally?: {
        /** The lines still name no winner. Preserve the dual's own decision and receipt. */
        keepsDecision?: true;
        /** A line can return a 0–0 tally without storing a score on its unplayed team match. */
        unplayedReply?: { score: Score; tieFormatRemoved?: true };
        /** Defer the team's changed result before the line that changed it. */
        teamFirst?: true;
        sides?: unknown[];
        tieFormat?: unknown;
        clearsTieFormatId?: true;
        clearsInitialScore?: true;
        unreturned?: true;
      };
      /**
       * a TEAM dual's own call: the sides `ensureSideLineUps` writes before the result (their line-ups from the
       * draw's), present only where they change the stored ones. Unlike a line's `dualTally`, the call returns no
       * `tieMatchUpResult`
       */
      ensuredSides?: unknown[];
      clearsInheritedTieFormat?: true;
      /** a TEAM dual's own call that disables auto-calc (`true`) or enables it (`null`, removed), as v1 stores it */
      disableAutoCalc?: true | null;
      /**
       * the call's notes, written onto its own matchUp with the result as v1's `addNotes` writes them inside
       * `modifyMatchUpScore`. A double exit may also send the note to the matches it awards.
       */
      notes?: string | { testing?: boolean };
    }
  | {
      op: 'setMatchUpDrawPositions';
      /** Drop the position fields a previous tally wrote for the departing team. */
      restoreDualSides?: true;
      omitUndefinedResultKeys?: true;
      /** A re-key before the score write leaves the winner's own key alone. */
      preservesWinningSide?: true;
      /** A released result loses its score before its subsequent reset. */
      clearsScore?: true;
      matchUpId: string;
      /** the positions placed in the matchUp, as v1 stores them: numbers, ascending */
      drawPositions: number[];
      /**
       * the position taken back out, when one is: the result goes with the participant, so the matchUp's score goes
       * too (v1's `removeSubsequentRoundsParticipant`)
       */
      removedDrawPosition?: number;
      /** The removed awardee leaves a separately certified pending foreign exit; position removal supplies its notice. */
      withdrawsPendingAward?: true;
      /**
       * the position placed in by the same write, when one is: a changed winner replacing the old one; a loser gone
       * on through a BYE into the matchUp an unwind left holding their position, whose notice is then the last
       */
      placedDrawPosition?: number;
      /**
       * false where v1 announces the placement with no event or tournament: the winner a double exit's produced exit is
       * awarded to, sent on by `doubleExitAdvancement`. The write is the same; only the notice's ids differ
       */
      announcesContext?: false;
      /** The arrival opens a match with no status or an exit that awarded nobody. */
      opensToBePlayed?: true;
      /** A position advanced through a BYE, announced as `advanceWinner`. */
      advancesThroughBye?: true;
      /** A held award uses the BYE notice but places a winner through drawPositionPlacement. */
      placesAwardee?: true;
      /**
       * with `advancesThroughBye`: the advance is a settle pass's (`reconcileByeAdvancements`, a seat an unwind freed
       * beside a standing BYE), or the participant a held exit is awarded to going on (`directWinner`),
       * which v1 announces with the event
       */
      announcesEvent?: true;
      /**
       * the BYE whose withdrawal takes the position back out (an unwind's `removeDirectedBye`): announced as v1's
       * `clearDrawPosition` announces it, `removeDrawPosition-<that BYE's drawPosition>`, with neither event nor tournament
       */
      withdrawnByePosition?: number;
      /**
       * with `withdrawnByePosition`: the matchUp held a pending exit the withdrawn BYE had carried a position into (a
       * passage's landing), which goes with the position as v1's `updateMatchUpStatusAfterRemoval` takes it: to be
       * played, its provenance removed (a pending exit holds no winner, score or codes to take)
       */
      clearsPendingExit?: true;
      /**
       * true where v1's removal is handed the event and the tournament (a converged landing's reclaim,
       * `serveConvergedLoserLink`, `reclaimSingleExitBye`): the withdrawal's notices name both
       */
      namesContext?: true;
      /**
       * an awarded produced copy withdrawn as its relay's BYE goes: keep the legitimate occupant and blank score,
       * reset the result and remove its provenance before the arriving loser is planned
       */
      withdrawsProducedExit?: true;
      /**
       * the position of a participant awarded a carried exit, taken back out of the matchUp they went on into when the
       * carry is withdrawn by a relabel (v1's `relabelWithoutDirection`): announced as `releaseAdvancedDrawPosition`,
       * with the event; the matchUp's score is left as it is (there is none: a result there keeps the carry)
       */
      releasedDrawPosition?: number;
      /** The entrant takes a receiver's supported exit as part of this placement. */
      awardedSide?: 1 | 2;
      placementOrigin?: SideExitProvenance;
    }
  | {
      op: 'assignPosition';
      seed?: SeedAssignment;
      qualifierPlaced?: true;
      /** A Decider taking its two finalists with no separate result write. */
      matchUpId?: string;
      /** The assignment announces at an explicit return boundary after its nested arrivals. */
      announcesAssignments?: false;
      structureId: string;
      drawPosition: number;
      /** the participant placed at the drawPosition's stored assignment (a loser fed across a link) */
      participantId: string;
    }
  | {
      op: 'exchangeDrawPositions';
      /**
       * a swap's relabel in a later round of its structure: the two positions exchanged in the matchUp and sorted,
       * a decided matchUp's winner carried across the re-sort with its score and side facts (v1's
       * `exchangeMatchUpPositions`, the same function)
       */
      matchUpId: string;
      structureId: string;
      /** the old winner's position */
      positionA: number;
      /** the old loser's position, when they held one */
      positionB?: number;
    }
  | {
      op: 'relabelPosition';
      /**
       * a swap's relabel downstream: the seat's occupant changes identity, nothing else; v1 announces and stamps
       * nothing for it (`swapWinnerLoser`)
       */
      /** the seat is a qualifier's, taken over by the new winner of their final */
      qualifierReplaced?: true;
      structureId: string;
      drawPosition: number;
      participantId: string;
    }
  | {
      op: 'clearPosition';
      /** A reserved qualifier seat keeps the reservation and the draw's seed list. */
      qualifierRemoved?: true;
      /** A winner released from a linked seat also announces the receiving match. */
      releasedWinnerMatchUpId?: string;
      /** The structure whose seat is emptied. */
      structureId: string;
      drawPosition: number;
      /** whose seat it was: their seed entry in that structure goes with them (v1's `removeDirectedLoser`) */
      participantId: string;
    }
  | {
      op: 'mergeSideExitProvenance';
      omitUndefinedResultKeys?: true;
      /**
       * a side's exit provenance merged into what the matchUp carries, through v1's `mergeSideExitProvenance` (which
       * admits it): a carried exit's entry on the side its carrier arrived at (`progressExitStatus`)
       */
      matchUpId: string;
      provenance: SideExitProvenance;
      /** a carry recorded beside a BYE announces itself after any earlier quiet result write */
      announcedAs?: 'progressExitStatus' | 'refreshArrivals' | 'refreshArrivalsFrom';
    }
  | {
      op: 'setSideExitProvenance';
      /**
       * a matchUp's exit provenance replaced by what an unwind leaves, through v1's `setSideExitProvenance`: absent (or
       * empty), the field is removed (a cleared double exit's produced exit, its origin withdrawn)
       */
      matchUpId: string;
      provenance?: SideExitProvenance;
      /** A carry removed beside a BYE announces that provenance write without rewriting the BYE's result. */
      announcedAs?: 'relabelLoserExit' | 'withdrawDisplacedCarry' | 'withdrawProducedExits';
      /** The displaced carrier takes the reason on this side with its provenance. */
      blankExitSide?: 1 | 2;
      announcesEvent?: false;
    }
  | {
      op: 'announcePositionAssignments';
      announcesSeed?: true;
      /** Recursive withdrawal returns without tournament context. */
      announcesTournament?: false;
      /** Return-time notice: nested BYE assignments announce before their parent. No state write. */
      structureId: string;
      announcesEvent?: false;
    }
  | {
      op: 'assignBye';
      /** A correction released the old position. Leave the participant key absent. */
      omitsParticipant?: true;
      /** A converging result withdrew the prior loser before the BYE service places this seat. */
      clearsDisplacedPosition?: true;
      /** The matchUp whose assignment is cleared before the BYE is placed. */
      matchUpId?: string;
      /** False when a separate return-time op announces this placement. */
      announcesAssignments?: false;
      /** a FIRST_MATCHUP reservation: the consolation seat a loser who has won can never fill */
      structureId: string;
      drawPosition: number;
      /** the marker `assignDrawPositionBye` writes for a propagation placement, so a withdrawal can recognise it */
      byeFromPropagation: boolean;
      /**
       * false where v1 announces the structure's assignments with no event: a seat a produced exit leaves unfillable
       *. The notice keeps an event an earlier placement in the same structure announced (`preserveNoticeIdentity`)
       */
      announcesEvent?: false;
    }
  | {
      op: 'setMatchUpBye';
      /** The reasons of the exits standing here, in place of what the matchUp holds. */
      sideReasons?: Record<number, string>;
      /** Drop reasons that belong only to a result entered opposite a BYE. */
      restoresBye?: true;
      /** The direct BYE service preserves this field; result-writer paths clear it. */
      preservesOrderOfFinish?: true;
      /** the matchUp the reserved seat is in: BYE, its score and winner removed (v1's `setMatchUpStatusBYE`) */
      matchUpId: string;
      /** false where v1 announces it with no event: a seat a produced exit leaves unfillable */
      announcesEvent?: false;
      /**
       * the matchUp held a pending exit this call sends on (`heldExitSentOps`): its scored time stays until v1's
       * `reconcileScoredTimes` takes it, announced last
       */
      leavesScoredTime?: true;
    }
  | {
      op: 'withdrawBye';
      /** Quiet own-key writes made by positionClear even where status and seats do not change. */
      clearedWinnerIds?: string[];
      /**
       * an unwind's `removeDirectedBye` on a seat: the stored assignment's BYE and its propagation marker removed,
       * where one stands; the structure's assignments announced with neither event nor tournament either way
       */
      structureId: string;
      drawPosition: number;
      /**
       * false where v1 announces no assignments for it: a BYE its round-1 loser cascade takes back
       * (`handleLoserMatchUpRemoval` → `drawPositionRemovals`, the unwind walk)
       */
      announcesAssignments?: false;
    }
  | {
      op: 'clearMatchUpBye';
      /** The reasons of the exits standing here, in place of what the matchUp holds. */
      sideReasons?: Record<number, string>;
      /**
       * the matchUp a withdrawn BYE stood in, to be played again, announced as `removeDrawPosition-<drawPosition>`
       * with neither event nor tournament
       */
      matchUpId: string;
      drawPosition: number;
      /** A carried exit waits when the BYE goes. A later award writes its own result. */
      rederived?: { matchUpStatus: MatchUpStatusUnion };
      /** the relayed copy converged onward: its surviving origin is retained by the unwind's separate ops */
      retainedOnwardMatchUpId?: string;
      /**
       * true where v1's removal is handed the event and the tournament (a converged landing's reclaim,
       * `serveConvergedLoserLink`, `reclaimSingleExitBye`): the withdrawal's notices name both
       */
      namesContext?: true;
      /** A final retains the actual carrier's award while this relay's produced copy is withdrawn (clear or certified plain winner). */
      retainedCarriedAward?: {
        matchUpId: string;
        carrierDrawPosition: number;
        participantId: string;
        matchUpStatus: MatchUpStatusUnion;
        provenance: SideExitProvenance;
      };
    }
  | {
      op: 'setParticipantResults';
      /** a round robin's group or an ad hoc structure: its assignments take the tallies (`writeAssignmentResults`) */
      structureId: string;
      /**
       * each participant's tally after the call, as `tallyParticipantResults` gives it; an ad hoc roster's every
       * entrant among them (`withEntrantTallies`), as its list is never rebuilt
       */
      participantResults: { [participantId: string]: TallyResult };
      /** an ad hoc roster stored before 8.0.0: the shaped list the structure takes before its tallies are written */
      roster?: PositionAssignment[];
    }
  | {
      op: 'setSideLineUp';
      /** Refresh both sides from the line-ups without writing a dual result. */
      matchUpId: string;
      announcedAs: 'ensureSidLineUps';
      /** A reopened receiver with no saved line-ups returns to having no stored sides. */
      sides: unknown[] | null;
      quiet?: true;
    }
  | {
      op: 'setSideLineUp';
      /** The assignment ensures these sides before the carry; its actual notice follows the placement. */
      quiet?: true;
      /**
       * a TEAM dual a team is directed into: the team's line-up on its side, as v1 writes it, the winning team's
       * by `propagateLineUp` (`directWinner`), the losing team's by `propagateLoserLineUp` (`directLoser`) and, past a BYE,
       * on the dual beyond by its assignment (`updateSideLineUp`, from the draw's line-ups). The matchUp's
       * sides are made, numbered 1 and 2, keeping what each held, and the line-up set on this one
       */
      matchUpId: string;
      sideNumber: number;
      /** the line-up's team: written to the side they hold once placed, `sideNumber` where they are not seated */
      participantId?: string;
      lineUp: unknown;
      /** the v1 writer that announces it (`updateSideLineUp`'s context is spelled so) */
      announcedAs:
        'directWinner' | 'directLoser' | 'updateSidLineUp' | 'removeDirectedLoser' | 'assignDrawPositionBye-TEAM';
      /** C21: delete the line-up on an existing stored side, preserving the sides array. */
      clearsLineUp?: true;
      /** false when the coalesced notice has no event; a standing award retains its assignment's identity */
      announcesEvent?: false;
    }
  | {
      op: 'setMatchUpSchedule';
      /**
       * Schedule and play times from the scheduling module. The result stamps scoredTime last.
       */
      matchUpId: string;
      schedule: MatchUpSchedule;
      timeItems?: MatchUp['timeItems'];
    }
  | {
      op: 'setOrderOfFinish';
      /**
       * a TEAM dual's line's place in its collection's finishing order (`orderOfFinish`): absent, removed. Planned per
       * line whose number a line's write changes (the line itself, and the later lines of a cleared one), after that
       * line's result and before the dual's, as v1's `modifyMatchUpScore` writes them
       */
      matchUpId: string;
      orderOfFinish?: number;
    }
  | { op: 'setFinishingRound'; matchUpId: string; finishingRound: number; range?: MatchUp['finishingPositionRange'] }
  | { op: 'setMatchUpNotes'; matchUpId: string; notes: string | { testing?: boolean } }
  | { op: 'initializeMatchUpScoredTime'; matchUpId: string }
  | { op: 'clearMatchUpScoredTime'; matchUpId: string }
  | {
      op: 'replaceMatchUp';
      /**
       * RECORDED: the stored matchUp as the double-exit module left it on a copy of the draw
       * (`plan/recordedCascade.ts`), written whole: its own fields. A dual's lines (`tieMatchUps`) are not among them:
       * the dual keeps the lines it holds, and a line that changed has an op of its own
       */
      matchUpId: string;
      matchUp: MatchUp;
      /** the copy's object graph, which apply leaves on the stored draw (`recording.ts`) */
      recording?: Recording;
    }
  | {
      op: 'replaceStructureState';
      /**
       * RECORDED: a structure's own fields (its matchUps and child structures apart) as the module left them; a round
       * robin's group is a structure of its own, its tally among its fields
       */
      structureId: string;
      state: Record<string, unknown>;
      recording?: Recording;
    }
  | {
      op: 'replaceDrawState';
      /** RECORDED: the draw's own fields (its structures apart) as the module left them */
      drawId: string;
      state: Record<string, unknown>;
      recording?: Recording;
    }
  | {
      op: 'announceRecorded';
      /** RECORDED: the notices the module and the settle passes buffered, in their order */
      notices: RecordedNotice[];
      /**
       * the tournaments and topics the copy's writes marked modified, each in its order: a notice marks them whether or
       * not anyone subscribes, so the buffer alone does not say. Absent where the provider cannot expose its marks
       */
      marks?: { tournamentIds: string[]; topics: string[] };
      /**
       * AS WRITTEN (`plan.ts` `recordedWhole`): the program is the whole of v1's write for the call, its settle passes
       * among it. Work a has-work predicate finds on what it leaves is work v1 leaves for the next call's settle, on
       * the stored record as on the copy, so no predicate is asked of it (`decide.ts` `settleSites`)
       */
      asWritten?: true;
      /**
       * STOPPED AT THE FORWARD BOUND (`plan/recordedCall.ts`): v1's forward settle stopped at its pass limit on the run
       * this program was read off, and the call returns its `FORWARD_SETTLE_EXHAUSTED` warning. What that pass still
       * owes on what the program leaves is what v1 leaves owed: `settleForwardConsequences` is not asked of it
       * (`settleWork.ts` `predictSettleWork`); every other predicate is
       */
      forwardExhausted?: true;
    }
  | { op: 'stampUpdatedAt'; entity: 'matchUp' | 'structure' | 'drawDefinition'; id: string };

/**
 * RECORDED: one buffered notice as data. `fields` is its payload in v1's key order with the entity it carried (the
 * matchUp, the draw, a structure's assignments) left null: apply puts the stored one there. An in-context notice is
 * `deferred`: its builder's own tournament id (the payload's can be one an earlier notice of the call left it,
 * `preserveNoticeIdentity`), and whether the builder was bound without the tournament record.
 */
export type RecordedNotice = {
  topic: string;
  key: string;
  eventId?: string;
  context?: string;
  fields: Record<string, unknown>;
  deferred?: { tournamentId?: string; contextless: boolean };
};

/** the entity each topic's payload carries, which apply replaces with the stored one */
export const RECORDED_ENTITY: Record<string, string> = {
  [MODIFY_POSITION_ASSIGNMENTS]: 'positionAssignments',
  [MODIFY_DRAW_DEFINITION]: 'drawDefinition',
  [MODIFY_MATCHUP]: 'matchUp',
};

/** the op vocabulary as a literal union, which `verify:outcome-spec` holds to the spec; checked against `OutcomeOp` */
export type OutcomeOpName =
  | 'setMatchUpResult'
  | 'setMatchUpDrawPositions'
  | 'exchangeDrawPositions'
  | 'relabelPosition'
  | 'assignPosition'
  | 'clearPosition'
  | 'mergeSideExitProvenance'
  | 'setSideExitProvenance'
  | 'assignBye'
  | 'announcePositionAssignments'
  | 'setMatchUpBye'
  | 'withdrawBye'
  | 'clearMatchUpBye'
  | 'setParticipantResults'
  | 'setSideLineUp'
  | 'setMatchUpNotes'
  | 'setMatchUpSchedule'
  | 'initializeMatchUpScoredTime'
  | 'clearMatchUpScoredTime'
  | 'setFinishingRound'
  | 'setOrderOfFinish'
  | 'replaceMatchUp'
  | 'replaceStructureState'
  | 'replaceDrawState'
  | 'announceRecorded'
  | 'stampUpdatedAt';
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const opNamesMatch: Same<OutcomeOpName, OutcomeOp['op']> = true;
export const OUTCOME_OP_NAMES_MATCH = opNamesMatch;

/** Cleanup is terminal; ordinary writer classification must see only the preceding program. */
export function splitScoredTimeCleanup(ops: OutcomeOp[]) {
  const start = ops.findIndex((op) => op.op === 'clearMatchUpScoredTime');
  const prefix = start < 0 ? ops : ops.slice(0, start);
  const suffix = start < 0 ? [] : ops.slice(start);
  if (suffix.some((op) => op.op !== 'clearMatchUpScoredTime' && op.op !== 'stampUpdatedAt'))
    throw new Error('scored-time cleanup must be terminal');
  const cleanup = suffix.filter((op): op is OpOf<'clearMatchUpScoredTime'> => op.op === 'clearMatchUpScoredTime');
  return { prefix, cleanup };
}

/**
 * One stamp per touched entity per call. The call's captured instant T (`nowIso()` reads it
 * inside an engine call), or the previous stamp + 1 ms when that is already T or later, so a stamp always moves on.
 */
export function nextStamp(previous: string | Date | undefined, now: string = nowIso()): string {
  // Match v1's epoch comparison, including Date objects, offsets and an invalid prior stamp.
  const previousMs = typeof previous === 'string' ? new Date(previous).getTime() : previous?.getTime();
  const currentMs = new Date(now).getTime();
  const next =
    previousMs !== undefined && !Number.isNaN(previousMs) && currentMs <= previousMs ? previousMs + 1 : currentMs;
  return new Date(next).toISOString();
}

type Stamped = { updatedAt?: string | Date };

/** Unknown temporal values belong to the projection cursor, never to stored or hydrated records. */
export type TemporalProjection = { scoredTimes: Set<string>; updatedAt: Set<string> };
type FoldContext = {
  refuseUnmigrated?: boolean;
  stampedBefore?: Set<string>;
  temporal?: TemporalProjection;
  phase?: 'ordinary-result' | 'ordinary-arrival';
  /** Native execution retains v1's input aliases; standalone folds and planning overlays copy their plan inputs. */
  bindResultInputs?: true;
  pendingScoredTimes?: Map<MatchUp, string>;
  pendingSchedules?: Map<MatchUp, MatchUpSchedule>;
  /** results whose scored time waits for the matchUp's stamp (`timedAtStamp`) */
  timedAtStamp?: Set<MatchUp>;
};

/**
 * Once per call, as v1 (`drawNotifications.ts` `stampUpdatedAt`): an entity this engine call has already stamped keeps
 * its stamp. `stampedBefore` names those the live call stamped before the plan was folded, which a COPY of the draw
 * cannot tell from the call's ledger; the ledger itself covers the live draw.
 */
function stamp(target: Stamped | undefined, key: string, { stampedBefore, temporal }: FoldContext) {
  const stamped = getCapturedStamps();
  if (target && !stampedBefore?.has(key) && !stamped?.has(target)) {
    if (temporal) {
      temporal.updatedAt.add(key);
      return;
    }
    target.updatedAt = nextStamp(target.updatedAt);
    stamped?.add(target);
  }
}

/**
 * The draw's entities this engine call has already stamped, as `entity:id` keys. An `executionQueue`, or a
 * competition call over several records, can stamp the draw before this `setMatchUpStatus` runs; a shadow copy of the
 * draw cannot see that, so the keys are read from the live draw before v1 writes.
 */
export function stampedInThisCall(drawDefinition?: DrawDefinition): Set<string> {
  return stampedIn(drawDefinition, getCapturedStamps());
}

/** The same keys, from a ledger already read from the provider. */
export function stampedIn(drawDefinition: DrawDefinition | undefined, stamped: WeakSet<object> | undefined) {
  const keys = new Set<string>();
  if (!stamped || !drawDefinition) return keys;
  if (stamped.has(drawDefinition)) keys.add(`drawDefinition:${drawDefinition.drawId}`);
  const { matchUps, structures } = indexDraw(drawDefinition);
  for (const [structureId, structure] of structures) if (stamped.has(structure)) keys.add(`structure:${structureId}`);
  for (const [matchUpId, matchUp] of matchUps) if (stamped.has(matchUp)) keys.add(`matchUp:${matchUpId}`);
  return keys;
}

// A saved result can still carry the old reset fixture. Replace its score
// locally: an untouched receiver may share that very same object.
function omitUndefinedResultKeys(matchUp: MatchUp, keepScore = false) {
  omitUnsetResultFields(matchUp);
  if (matchUp.sideExitProvenance === undefined) delete matchUp.sideExitProvenance;
  if (keepScore) return;
  const score = matchUp.score;
  if (score && Object.hasOwn(score, 'sets') && score.sets === undefined) {
    const { sets: _sets, ...value } = score;
    if (Object.values(value).every((v) => v === '' || v === undefined)) delete matchUp.score;
    else matchUp.score = value;
  }
}

// An undeciding line can update the dual's last scoring time. It
// leaves the decision, its score and its receipts in place.
function keepDualDecision(matchUp: MatchUp, context: FoldContext) {
  omitUnsetLineUps(matchUp);
  if (matchUp.tieFormat === undefined) delete matchUp.tieFormat;
  if (matchUp.schedule?.scoredTime) applyResultScoredTime(matchUp, context);
}

function applyExitReceipt(matchUp: MatchUp, op: Extract<OutcomeOp, { op: 'setMatchUpResult' }>) {
  if (op.replaysCarriedExit) {
    const provenance = matchUp.sideExitProvenance;
    clearSideExitProvenance(matchUp);
    setSideExitProvenance({ matchUp, provenance });
    delete matchUp.winningSide;
  }
  if (op.withdrawsCarry) {
    clearSideExitProvenance(matchUp);
    delete matchUp.winningSide;
  }
}

function writeResultScore(matchUp: MatchUp, op: OpOf<'setMatchUpResult'>, own: boolean, bind: boolean) {
  // A projected withdrawal can temporarily name TO_BE_PLAYED without resetting the games.
  if (op.clearsResult || (!own && op.resetsScore && isClearOutcome(op)))
    return removeResult(matchUp, !!op.clearsResult);
  const omit = !own && omitDerivedScore(matchUp.score, op.score);
  if (op.resetsScore) resetResult(matchUp, op.matchUpStatus, own, omit);
  if (op.score && !omit) matchUp.score = bind ? op.score : structuredClone(op.score);
  if (omit && (op.score || op.resetsScore)) omitUnsetResultFields(matchUp);
}

/** An exit with no points played stores no score, whether it was entered first or replaced a result. */
function dropBlankExitScore(matchUp: MatchUp) {
  const { matchUpStatus, score } = matchUp;
  if (!score || !isAnyExit(matchUpStatus)) return;
  const blank = Object.values(score).every((value) => !value || (Array.isArray(value) && !value.length));
  if (blank) delete matchUp.score;
}

function writeResultOptions(matchUp: MatchUp, op: Extract<OutcomeOp, { op: 'setMatchUpResult' }>) {
  if (op.processCodes?.length) matchUp.processCodes = [...op.processCodes];
  else if (op.processCodes) delete matchUp.processCodes;
  if (op.disableAutoCalc !== undefined)
    setFirstClassOrExtension({
      element: matchUp,
      attribute: 'disableAutoCalc',
      name: DISABLE_AUTO_CALC,
      value: op.disableAutoCalc,
    });
}

function setMatchUpResult(matchUp: MatchUp, op: Extract<OutcomeOp, { op: 'setMatchUpResult' }>, context: FoldContext) {
  const { phase, bindResultInputs } = context;
  writeExitScoreLines(matchUp, op);
  if (op.dualTally?.keepsDecision) return keepDualDecision(matchUp, context);
  const dualBefore = dualResultBefore(matchUp, op, context);
  const ordinary = phase === 'ordinary-result';
  applyExitReceipt(matchUp, op);
  writeResultOptions(matchUp, op);
  // a dual's sides and tieFormat as `updateTieMatchUpScore` rewrites them before its tally
  if (op.dualTally?.sides) matchUp.sides = structuredClone(op.dualTally.sides) as MatchUp['sides'];
  if (op.ensuredSides) matchUp.sides = structuredClone(op.ensuredSides) as MatchUp['sides'];
  if (op.dualTally?.tieFormat) matchUp.tieFormat = structuredClone(op.dualTally.tieFormat) as MatchUp['tieFormat'];
  if (op.dualTally?.clearsTieFormatId) delete matchUp.tieFormatId;
  if (op.clearsInheritedTieFormat) dropInheritedTieFormat(matchUp);
  if (op.dualTally?.clearsInitialScore) delete matchUp.score;
  if (op.initializesScore) delete matchUp.score;
  const own = op.statusReasons?.matchUpId === matchUp.matchUpId;
  writeResultScore(matchUp, op, own, ordinary || !!bindResultInputs);
  matchUp.matchUpStatus = op.matchUpStatus;
  dropBlankExitScore(matchUp);
  clearOrderOfFinishUnlessCompleted(matchUp);
  if (op.matchUpFormat) matchUp.matchUpFormat = op.matchUpFormat;
  // A deduction changes points only, including on a paused match with a pending receipt.
  if (op.exitScoreLines === undefined) clearResolvedSideExitProvenance(matchUp, own);
  if (op.deletesWinningSide) delete matchUp.winningSide;
  else if (op.winningSide) matchUp.winningSide = op.winningSide;
  else if (op.removesWinningSide) delete matchUp.winningSide;
  else if (
    (op.announcedAs === 'reconcileScoredTimes' && op.matchUpStatus !== BYE) ||
    op.announcedAs === 'withdrawProducedExits'
  )
    delete matchUp.winningSide;
  else if (bindResultInputs) {
    if (matchUp.winningSide) delete matchUp.winningSide;
  } else if (!op.resetsScore) delete matchUp.winningSide;
  if (op.statusReasons && own) writeStatusReasons(matchUp, op.statusReasons);
  if (op.carriedReason) {
    const { sideNumber, code } = op.carriedReason;
    matchUp.sideStatusCodes = { ...matchUp.sideStatusCodes, [sideNumber]: code };
  }
  if (op.notes) Object.assign(matchUp, { notes: op.notes });
  // The ordinary phased writer applies its time after the arrival notice.
  if (ordinary) return;
  if (dualBefore?.tally && dualBefore.unstamped && dualBefore.result === storedResult(matchUp)) return;
  if (dualBefore && !dualBefore.tally && entersOwnDualResult(matchUp, dualBefore.heldOwn))
    withdrawScoredTime(matchUp, context);
  timeResult(matchUp, context, op.timedAtStamp);
}

/** the result's scored time: now, or at the matchUp's stamp where v1's last pass gives it (`timedAtStamp`) */
function timeResult(matchUp: MatchUp, context: FoldContext, atStamp?: true): void {
  if (atStamp) (context.timedAtStamp ??= new Set()).add(matchUp);
  else applyResultScoredTime(matchUp, context);
}

/**
 * A TEAM dual as it stood before its write: its stored result, whether that was entered on the dual itself, and whether
 * the write is its lines' tally (`dualTally`) or the dual's own call. A tally that leaves an unstamped dual's result as
 * it was gives it no time: an untouched historical result keeps its stored schedule. Undefined for any other matchUp.
 */
function dualResultBefore(
  matchUp: MatchUp,
  op: Extract<OutcomeOp, { op: 'setMatchUpResult' }>,
  { pendingScoredTimes, temporal }: FoldContext,
) {
  if (!matchUp.tieMatchUps?.length) return undefined;
  const pending = pendingScoredTimes?.has(matchUp) || temporal?.scoredTimes.has(matchUp.matchUpId);
  return {
    unstamped: !pending && !matchUp.schedule?.scoredTime,
    heldOwn: dualHeldOwnResult(matchUp),
    result: storedResult(matchUp),
    tally: !!op.dualTally,
  };
}

/** a result entered on the dual itself replaces the time its lines gave it (`entersOwnDualResult`) */
function withdrawScoredTime(matchUp: MatchUp, { pendingScoredTimes, temporal }: FoldContext): void {
  pendingScoredTimes?.delete(matchUp);
  temporal?.scoredTimes.delete(matchUp.matchUpId);
  if (matchUp.schedule) delete matchUp.schedule.scoredTime;
}

/** A native result's schedule lands after finishing order and its result notice's stamp. */
function applyResultScoredTime(
  matchUp: MatchUp,
  { temporal, pendingScoredTimes, pendingSchedules }: FoldContext,
): void {
  const pending = pendingScoredTimes?.has(matchUp);
  const action = scoredTimeAction(matchUp, pending || temporal?.scoredTimes.has(matchUp.matchUpId));
  // a dual takes its time from its lines (its first score's, or once decided its last line's); a line written in this
  // call may hold its time pending
  const lineTime = (line: MatchUp) => pendingScoredTimes?.get(line) ?? line.schedule?.scoredTime;
  const lastLine = temporal ? undefined : lastLineScoredTime(matchUp, lineTime);
  const firstLine = temporal ? undefined : dualFirstScoredTime(matchUp, lineTime);
  if (action === 'initialize') {
    if (temporal) {
      matchUp.schedule ??= {};
      temporal.scoredTimes.add(matchUp.matchUpId);
    } else if (
      pendingScoredTimes &&
      (matchUp.collectionId || !Object.hasOwn(matchUp, 'updatedAt') || pendingSchedules?.has(matchUp))
    )
      pendingScoredTimes.set(matchUp, firstLine ?? nowIso({ kind: 'scoredTime', target: matchUp }));
    else {
      matchUp.schedule ??= {};
      matchUp.schedule.scoredTime = firstLine ?? nowIso({ kind: 'scoredTime', target: matchUp });
    }
  } else if (action === 'clear') {
    pendingScoredTimes?.delete(matchUp);
    temporal?.scoredTimes.delete(matchUp.matchUpId);
    deleteScheduleAttributes(matchUp, 'scoredTime');
  } else if (lastLine) {
    if (pending) pendingScoredTimes?.set(matchUp, lastLine);
    else if (matchUp.schedule?.scoredTime) matchUp.schedule.scoredTime = lastLine;
  }
}

/** The score-reset writer clears the result and rescues the standing format/provenance. */
function resetResult(matchUp: MatchUp, matchUpStatus: MatchUpStatusUnion, own: boolean, keepUnscored: boolean): void {
  const provenance = own || isAnyExit(matchUpStatus) ? matchUp.sideExitProvenance : undefined;
  const format = matchUp.matchUpFormat;
  clearResult(matchUp, keepUnscored);
  if (provenance) matchUp.sideExitProvenance = provenance;
  if (format) matchUp.matchUpFormat = format;
}

/**
 * The draw's matchUps (a round robin's groups included) and its top-level structures, by id. A walk of what this draw
 * holds, not `getMatchUpsMap`: the draw folded into is a shadow COPY in `differential`, so there is no map of it to
 * reuse, and the pipeline's own map (the one build `verify:hydrations` holds to v1) is not rebuilt.
 */
function indexDraw(drawDefinition: DrawDefinition, ops: OutcomeOp[] = []) {
  const matchUps = new Map<string, MatchUp>();
  const structureOf = new Map<string, string>();
  const structures = new Map<string, Structure>();
  // a round robin's groups, by id: the structures a tally is written in
  const groups = new Map<string, Structure>();
  const visit = (structure: Structure) => {
    for (const matchUp of matchUpsOf(structure) ?? []) {
      // a TEAM dual's lines are stored inside it, and written where they are
      for (const stored of [matchUp, ...(matchUp.tieMatchUps ?? [])]) {
        matchUps.set(stored.matchUpId, stored);
        structureOf.set(stored.matchUpId, structure.structureId);
      }
    }
    for (const child of structuresOf(structure) ?? []) {
      groups.set(child.structureId, child);
      visit(child);
    }
  };
  for (const structure of drawDefinition.structures ?? []) {
    structures.set(structure.structureId, structure);
    visit(structure);
  }
  // A named team can lose its assignment before its position is withdrawn
  // from the next dual. Only seats already open on entry count as unnamed.
  const openSeats = new Map<string, Set<number>>();
  for (const op of ops) {
    if (op.op !== 'setMatchUpDrawPositions') continue;
    if (matchUps.get(op.matchUpId)?.matchUpType !== TEAM) continue;
    const id = structureOf.get(op.matchUpId);
    if (!id || openSeats.has(id)) continue;
    const seats = positionAssignmentsOf(structures.get(id) ?? groups.get(id)) ?? [];
    const open = seats.filter((seat) => !seat.participantId && !seat.bye && !seat.qualifier);
    openSeats.set(id, new Set(open.map((seat) => seat.drawPosition)));
  }
  return { matchUps, structureOf, structures, groups, openSeats };
}

type DrawIndex = ReturnType<typeof indexDraw>;
type OpOf<K extends OutcomeOp['op']> = Extract<OutcomeOp, { op: K }>;
type Folded = { error?: string };

function writeDrawPositions(
  op: OpOf<'setMatchUpDrawPositions'>,
  matchUp: MatchUp,
  drawDefinition: DrawDefinition,
  { openSeats, structureOf }: DrawIndex,
) {
  const structureId = structureOf.get(op.matchUpId);
  const open = structureId && matchUp.matchUpType === TEAM ? openSeats.get(structureId) : undefined;
  // A RELEASE TAKES A POSITION OUT; IT NEVER PUTS ONE BACK. Its positions are read from the view the plan was made
  // from, and an earlier write in the same call can already have taken another position out of the matchUp: written
  // as read, the release restored it (census FEED_IN_CHAMPIONSHIP_TO_SF 8/7 21070468: clearing `Main|1|4`'s double
  // walkover withdrew the BYE beside `Consolation|2|1`, which took dp 4 back out of `Consolation|3|1`; releasing
  // `Consolation|2|2`'s awardee then wrote [4] there, and dp 4 stood in a matchUp its feeder had not decided)
  const held = matchUp.drawPositions ?? [];
  const drawPositions = op.releasedDrawPosition
    ? op.drawPositions.filter((position) => !position || held.includes(position))
    : op.drawPositions;
  // Even a suspended line can have stored its dual's position before a team
  // was assigned. Remove that fact when the position leaves, before re-keying.
  if (op.restoreDualSides || open?.size) {
    for (const side of matchUp.sides ?? []) {
      if (!('drawPosition' in side) || typeof side.drawPosition !== 'number') continue;
      const position = side.drawPosition;
      if (!held.includes(position) || drawPositions.includes(position)) continue;
      if (!op.restoreDualSides && !open?.has(position)) continue;
      delete side.drawPosition;
      if ('displaySideNumber' in side && side.displaySideNumber === side.sideNumber) delete side.displaySideNumber;
    }
  }
  setMatchUpDrawPositions({
    structureId,
    drawDefinition,
    drawPositions,
    matchUp,
  });
}

function foldMatchUpWrite(
  op: OpOf<'setMatchUpResult'> | OpOf<'setMatchUpDrawPositions'>,
  index: DrawIndex,
  drawDefinition: DrawDefinition,
  context: FoldContext,
): Folded {
  const matchUp = index.matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `${op.op}: no matchUp ${op.matchUpId}` };
  if (op.op === 'setMatchUpResult') {
    setMatchUpResult(matchUp, op, context);
    if (op.restoreDualSides) {
      const structure = index.structures.get(index.structureOf.get(op.matchUpId)!);
      const occupied = positionAssignmentsOf(structure)?.some(
        (a) => a.participantId && matchUp.drawPositions?.includes(a.drawPosition),
      );
      restoreUnplayedDualSides(matchUp, !!occupied);
    }
  }
  // through the one writer, which normalises the positions and re-keys a side's facts if an occupant changes side
  else {
    writeDrawPositions(op, matchUp, drawDefinition, index);
    // the pending exit the matchUp held goes with the position (v1's `updateMatchUpStatusAfterRemoval`); a pending
    // exit has no winner, score or codes to take (`ownCarryAlone`)
    if (op.clearsPendingExit) {
      matchUp.matchUpStatus = TO_BE_PLAYED;
      setSideExitProvenance({ matchUp, provenance: undefined });
    }
    if (op.withdrawsPendingAward) delete matchUp.winningSide;
    if (op.withdrawsProducedExit) {
      matchUp.matchUpStatus = TO_BE_PLAYED;
      delete matchUp.winningSide;
      setSideExitProvenance({ matchUp, provenance: undefined });
      clearOrderOfFinishUnlessCompleted(matchUp);
    }
    // the arrival that decides the matchUp by the carried exit beside it: its codes re-derived (`progressExitStatus`)
    if (op.placementOrigin) mergeSideExitProvenance({ matchUp, provenance: structuredClone(op.placementOrigin) });
    if (op.awardedSide) matchUp.winningSide = op.awardedSide;
    // Placement removes the old empty winner on saved draws. The following BYE advance leaves it alone.
    if (op.placesAwardee && matchUp.winningSide === undefined) delete matchUp.winningSide;
    // A plain onward release leaves the result keys alone; its later reset removes the winner. An advance
    // through a BYE adds no winner key, as `assignDrawPositionBye` adds none.
    if (!op.preservesWinningSide && !op.releasedDrawPosition && !op.advancesThroughBye && !matchUp.winningSide)
      delete matchUp.winningSide;
    // after the winner's key, as the arrival writes them
    if (op.opensToBePlayed) matchUp.matchUpStatus = TO_BE_PLAYED;
    if (op.removedDrawPosition || op.clearsScore) delete matchUp.score;
    if (
      op.clearsPendingExit ||
      op.withdrawsPendingAward ||
      op.withdrawsProducedExit ||
      op.awardedSide ||
      op.removedDrawPosition ||
      op.clearsScore
    )
      applyResultScoredTime(matchUp, context);
  }
  if (op.omitUndefinedResultKeys) omitUndefinedResultKeys(matchUp, op.omitUndefinedResultKeys === 'keepScore');
  return {};
}

function foldAssignPosition(
  op: OpOf<'assignPosition'> | OpOf<'relabelPosition'>,
  { structures, matchUps }: DrawIndex,
): Folded {
  const holder = structures.get(op.structureId);
  const assignments = positionAssignmentsOf(holder);
  let assignment = assignments?.find((candidate) => candidate.drawPosition === op.drawPosition);
  // A stored match can name a vacant position without an assignment.
  // Only a new arrival can occupy it. A relabel needs an existing seat.
  if (
    !assignment &&
    op.op === 'assignPosition' &&
    assignments &&
    isDrawPosition(op.drawPosition) &&
    matchUpsOf(holder)?.some((m) => m.drawPositions?.includes(op.drawPosition))
  ) {
    assignment = { drawPosition: op.drawPosition };
    assignments.push(assignment);
  }
  if (!assignment) return { error: `assignPosition: no drawPosition ${op.drawPosition} in ${op.structureId}` };
  if (op.op === 'assignPosition' && op.matchUpId) {
    const receiver = matchUps.get(op.matchUpId);
    if (!receiver) return { error: `assignPosition: no matchUp ${op.matchUpId}` };
    omitUndefinedResultKeys(receiver);
    dropLegacyStatusCodes(receiver);
  }
  if (op.op === 'assignPosition' && op.seed) {
    const structure = structures.get(op.structureId);
    if (!structure?.seedAssignments) return { error: 'assignPosition: missing seed assignments' };
    // The projected draw shares its original seed list with the live structure.
    structure.seedAssignments = [...structure.seedAssignments, { ...op.seed }];
  }
  assignment.participantId = op.participantId;
  return {};
}

function foldExchange(
  op: OpOf<'exchangeDrawPositions'>,
  { matchUps }: DrawIndex,
  drawDefinition: DrawDefinition,
): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `exchangeDrawPositions: no matchUp ${op.matchUpId}` };
  exchangeMatchUpPositions({
    structureId: op.structureId,
    positionA: op.positionA,
    positionB: op.positionB,
    drawDefinition,
    matchUp,
  });
  return {};
}

function foldClearPosition(op: OpOf<'clearPosition'>, { structures }: DrawIndex): Folded {
  const structure = structures.get(op.structureId);
  const assignment = positionAssignmentsOf(structure)?.find((candidate) => candidate.drawPosition === op.drawPosition);
  if (!structure || !assignment)
    return { error: `clearPosition: no drawPosition ${op.drawPosition} in ${op.structureId}` };
  delete assignment.participantId;
  if (op.qualifierRemoved) return {};
  // as v1 writes it: the structure's seeds without the participant, an absent list written empty
  Object.assign(structure, {
    seedAssignments: (structure.seedAssignments ?? []).filter(
      ({ participantId }) => participantId !== op.participantId,
    ),
  });
  return {};
}

function foldSideLineUp(
  op: OpOf<'setSideLineUp'>,
  { matchUps, structureOf }: DrawIndex,
  drawDefinition: DrawDefinition,
): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `setSideLineUp: no matchUp ${op.matchUpId}` };
  if (op.announcedAs === 'ensureSidLineUps') {
    if (op.sides === null) delete matchUp.sides;
    else matchUp.sides = structuredClone(op.sides) as MatchUp['sides'];
    return {};
  }
  if (op.clearsLineUp) {
    const target = matchUp.sides?.find((side) => side.sideNumber === op.sideNumber);
    if (target) delete target.lineUp;
    return {};
  }
  const lineUp = structuredClone(op.lineUp) as TeamCompetitor[];
  const seatedSideNumber =
    getSeatedSideNumber({
      structureId: structureOf.get(op.matchUpId),
      participantId: op.participantId,
      drawDefinition,
      matchUp,
    }) ?? op.sideNumber;
  // An assignment updates the numbered seat in place. Propagation builds both seats.
  if (op.announcedAs === 'updateSidLineUp') {
    commitAssignedLineUp(matchUp, seatedSideNumber, lineUp);
    return {};
  }
  matchUp.sides = [1, 2].map((sideNumber) => ({
    ...(matchUp.sides?.find((each) => each.sideNumber === sideNumber) ?? {}),
    sideNumber,
  }));
  const target = matchUp.sides.find(({ sideNumber }) => sideNumber === seatedSideNumber);
  if (target) target.lineUp = lineUp;
  return {};
}

function foldOrderOfFinish(op: OpOf<'setOrderOfFinish'>, { matchUps }: DrawIndex): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `setOrderOfFinish: no matchUp ${op.matchUpId}` };
  if (op.orderOfFinish === undefined) delete matchUp.orderOfFinish;
  else matchUp.orderOfFinish = op.orderOfFinish;
  return {};
}

function foldSchedule(
  op: OpOf<'setMatchUpSchedule'> | OpOf<'initializeMatchUpScoredTime'> | OpOf<'clearMatchUpScoredTime'>,
  { matchUps }: DrawIndex,
  context: FoldContext,
): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `${op.op}: no matchUp ${op.matchUpId}` };
  if (op.op === 'initializeMatchUpScoredTime') {
    applyResultScoredTime(matchUp, context);
    return {};
  }
  const { temporal, pendingSchedules } = context;
  temporal?.scoredTimes.delete(op.matchUpId);
  if (op.op === 'setMatchUpSchedule') {
    const schedule = structuredClone(op.schedule);
    if (op.timeItems) matchUp.timeItems = structuredClone(op.timeItems);
    // The public writer adds a new schedule after its outcome, before the scored-time write.
    if (pendingSchedules && !Object.hasOwn(matchUp, 'schedule')) pendingSchedules.set(matchUp, schedule);
    else matchUp.schedule = schedule;
  } else if (hasStaleDualScoredTime(matchUp)) applyScoredTime(matchUp, 'retain');
  else deleteScheduleAttributes(matchUp, 'scoredTime');
  return {};
}

function foldProvenance(op: OpOf<'mergeSideExitProvenance'>, { matchUps }: DrawIndex): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `mergeSideExitProvenance: no matchUp ${op.matchUpId}` };
  mergeSideExitProvenance({ matchUp, provenance: structuredClone(op.provenance) });
  if (op.omitUndefinedResultKeys) omitUndefinedResultKeys(matchUp);
  return {};
}

function foldSetProvenance(op: OpOf<'setSideExitProvenance'>, { matchUps }: DrawIndex): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `setSideExitProvenance: no matchUp ${op.matchUpId}` };
  setSideExitProvenance({ matchUp, provenance: op.provenance && structuredClone(op.provenance) });
  if (op.blankExitSide) blankSideExitCode(matchUp, op.blankExitSide);
  return {};
}

function foldAssignBye(
  op: OpOf<'assignBye'>,
  { structures, groups, matchUps }: DrawIndex,
  context: FoldContext,
): Folded {
  const positionAssignments = positionAssignmentsOf(structures.get(op.structureId) ?? groups.get(op.structureId));
  if (!positionAssignments) return { error: `assignBye: no structure ${op.structureId}` };
  // an assignment is never written without a drawPosition: a seat the plan could not name is no seat
  if (!isDrawPosition(op.drawPosition)) return { error: `assignBye: no drawPosition in structure ${op.structureId}` };
  let assignment = positionAssignments.find((candidate) => candidate.drawPosition === op.drawPosition);
  // as `assignDrawPositionBye`: a position the matchUps name but the assignments do not is added
  if (!assignment) {
    assignment = { drawPosition: op.drawPosition };
    positionAssignments.push(assignment);
  }
  if (op.clearsDisplacedPosition && assignment.participantId) {
    delete assignment.participantId;
    const matchUp = op.matchUpId && matchUps.get(op.matchUpId);
    if (matchUp) {
      delete matchUp.winningSide;
      applyResultScoredTime(matchUp, context);
    }
  }
  assignment.bye = true;
  if (op.omitsParticipant) delete assignment.participantId;
  else assignment.participantId = undefined;
  if (op.byeFromPropagation) assignment.byeFromPropagation = true;
  else delete assignment.byeFromPropagation;
  return {};
}

function foldSetMatchUpBye(op: OpOf<'setMatchUpBye'>, { matchUps }: DrawIndex, context: FoldContext): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `setMatchUpBye: no matchUp ${op.matchUpId}` };
  matchUp.matchUpStatus = BYE;
  if (matchUp.matchUpFormat === undefined) delete matchUp.matchUpFormat;
  delete matchUp.score;
  delete matchUp.winningSide;
  if (op.restoresBye) {
    delete matchUp.matchUpStatusCode;
    delete matchUp.sideStatusCodes;
  }
  if (!op.preservesOrderOfFinish) clearOrderOfFinishUnlessCompleted(matchUp);
  if (!op.leavesScoredTime) applyResultScoredTime(matchUp, context);
  return {};
}

function foldWithdrawBye(
  op: OpOf<'withdrawBye'>,
  { structures, groups, matchUps }: DrawIndex,
  context: FoldContext,
): Folded {
  const positionAssignments = positionAssignmentsOf(structures.get(op.structureId) ?? groups.get(op.structureId));
  const assignment = positionAssignments?.find((candidate) => candidate.drawPosition === op.drawPosition);
  if (!assignment) return { error: `withdrawBye: no drawPosition ${op.drawPosition} in ${op.structureId}` };
  for (const id of op.clearedWinnerIds ?? []) {
    const matchUp = matchUps.get(id);
    if (!matchUp) return { error: `withdrawBye: no matchUp ${id}` };
    delete matchUp.winningSide;
    applyResultScoredTime(matchUp, context);
  }
  delete assignment.bye;
  delete assignment.declinedParticipantId; // a decline goes with its BYE
  delete assignment.declinedMatchUpId;
  delete assignment.byeFromPropagation;
  if (assignment.participantId === undefined) delete assignment.participantId;
  return {};
}

function foldClearMatchUpBye(op: OpOf<'clearMatchUpBye'>, { matchUps }: DrawIndex, context: FoldContext): Folded {
  const matchUp = matchUps.get(op.matchUpId);
  if (!matchUp) return { error: `clearMatchUpBye: no matchUp ${op.matchUpId}` };
  matchUp.matchUpStatus = op.rederived?.matchUpStatus ?? TO_BE_PLAYED;
  delete matchUp.winningSide;
  // positionClear clears the side record before restoring the retained entry, so its own key moves last.
  const retained = op.rederived && matchUp.sideExitProvenance ? { ...matchUp.sideExitProvenance } : undefined;
  clearSideExitProvenance(matchUp);
  if (retained) setSideExitProvenance({ matchUp, provenance: retained });
  clearResolvedSideExitProvenance(matchUp);
  clearOrderOfFinishUnlessCompleted(matchUp);
  applyResultScoredTime(matchUp, context);
  return {};
}

// a matchUp that is no longer complete has no place in its cohort's order of finish (`setOrderOfFinish`); v1 clears it
// in modifyMatchUpScore, so the two pipelines write the same record
function clearOrderOfFinishUnlessCompleted(matchUp: MatchUp): void {
  if (!completedMatchUpStatuses.includes(matchUp.matchUpStatus as MatchUpStatusUnion)) delete matchUp.orderOfFinish;
}

function foldParticipantResults(op: OpOf<'setParticipantResults'>, { groups, structures }: DrawIndex): Folded {
  const structure = groups.get(op.structureId) ?? structures.get(op.structureId);
  // A first score can supply the entire roster to a structure that has
  // never stored one. Only an in-place tally needs the previous list.
  const positionAssignments = op.roster ? cloneData(op.roster) : positionAssignmentsOf(structure);
  if (!structure || !positionAssignments) return { error: `setParticipantResults: no group ${op.structureId}` };
  if (op.roster) Object.assign(structure, { positionAssignments });
  writeAssignmentResults({ positionAssignments, participantResults: op.participantResults });
  return {};
}

function foldStamp(
  op: OpOf<'stampUpdatedAt'>,
  { matchUps, structures, structureOf }: DrawIndex,
  drawDefinition: DrawDefinition,
  context: FoldContext,
): Folded {
  if (op.entity === 'drawDefinition') {
    if (op.id !== drawDefinition.drawId) return { error: `stampUpdatedAt: not this draw ${op.id}` };
    stamp(drawDefinition as Stamped, `drawDefinition:${op.id}`, context);
    return {};
  }
  const target = op.entity === 'matchUp' ? matchUps.get(op.id) : structures.get(op.id);
  if (!target) return { error: `stampUpdatedAt: no ${op.entity} ${op.id}` };
  stamp(target as Stamped, `${op.entity}:${op.id}`, context);
  if (op.entity === 'matchUp') {
    // as v1's stamp does: the pre-8.0.0 positional codes go from a matchUp the call touches, and so do reasons that no
    // longer describe its result
    dropLegacyStatusCodes(target as MatchUp);
    dropStaleStatusReasons(target as MatchUp, drawDefinition, structureOf.get(op.id));
    flushScoredTime(target as MatchUp, context);
  }
  return {};
}

/**
 * Fold `ops`, in order, into `drawDefinition`: the live stored draw, or a stored-shape copy of it. Ids resolve against
 * the draw given, never against a hydrated copy. An op naming something the draw does not hold is a planner defect,
 * returned rather than ignored, so a shadow apply cannot pass by writing nothing.
 */
export function applyOutcomeOps(
  drawDefinition: DrawDefinition,
  ops: OutcomeOp[],
  stampedBefore?: Set<string>,
  effects: Omit<FoldContext, 'stampedBefore'> = {},
): Folded {
  const index = indexDraw(drawDefinition, ops);
  if (effects.refuseUnmigrated !== undefined) {
    const refusal = plannedProvenanceRefusal(ops, index.matchUps, effects.refuseUnmigrated);
    if (refusal) return { error: refusal.info };
  }
  const context: FoldContext = {
    ...effects,
    stampedBefore,
    ...(effects.bindResultInputs ? { pendingScoredTimes: new Map(), pendingSchedules: new Map() } : {}),
  };
  for (const op of ops) {
    const folded = foldOne(op, index, drawDefinition, context);
    if (folded.error) return folded;
  }
  for (const matchUp of new Set([
    ...(context.pendingScoredTimes?.keys() ?? []),
    ...(context.pendingSchedules?.keys() ?? []),
    ...(context.timedAtStamp ?? []),
  ]))
    flushScoredTime(matchUp, context);
  return {};
}

function foldOne(op: OutcomeOp, index: DrawIndex, drawDefinition: DrawDefinition, context: FoldContext): Folded {
  const folded = foldWrite(op, index, drawDefinition, context);
  const matchUp = 'sideReasons' in op && op.sideReasons && index.matchUps.get(op.matchUpId);
  if (!folded.error && matchUp) {
    if (Object.keys(op.sideReasons ?? {}).length) matchUp.sideStatusCodes = { ...op.sideReasons };
    else delete matchUp.sideStatusCodes;
  }
  return folded;
}

function foldWrite(op: OutcomeOp, index: DrawIndex, drawDefinition: DrawDefinition, context: FoldContext): Folded {
  switch (op.op) {
    case 'setMatchUpResult':
    case 'setMatchUpDrawPositions':
      return foldMatchUpWrite(op, index, drawDefinition, context);
    case 'assignPosition':
    case 'relabelPosition':
      return foldAssignPosition(op, index);
    case 'exchangeDrawPositions':
      return foldExchange(op, index, drawDefinition);
    case 'clearPosition':
      return foldClearPosition(op, index);
    case 'mergeSideExitProvenance':
      return foldProvenance(op, index);
    case 'setSideExitProvenance':
      return foldSetProvenance(op, index);
    case 'announcePositionAssignments':
      return {};
    case 'assignBye':
      return foldAssignBye(op, index, context);
    case 'setMatchUpBye':
      return foldSetMatchUpBye(op, index, context);
    case 'withdrawBye':
      return foldWithdrawBye(op, index, context);
    case 'clearMatchUpBye':
      return foldClearMatchUpBye(op, index, context);
    case 'setParticipantResults':
      return foldParticipantResults(op, index);
    case 'setSideLineUp':
      return foldSideLineUp(op, index, drawDefinition);
    case 'setMatchUpNotes': {
      const match = index.matchUps.get(op.matchUpId);
      if (!match) return { error: `setMatchUpNotes: no matchUp ${op.matchUpId}` };
      Object.assign(match, { notes: op.notes });
      return {};
    }
    case 'setMatchUpSchedule':
    case 'initializeMatchUpScoredTime':
    case 'clearMatchUpScoredTime':
      return foldSchedule(op, index, context);
    case 'setFinishingRound': {
      const match = index.matchUps.get(op.matchUpId);
      if (!match) return { error: `setFinishingRound: no matchUp ${op.matchUpId}` };
      match.finishingRound = op.finishingRound;
      if (op.range) match.finishingPositionRange = op.range;
      else delete match.finishingPositionRange;
      return {};
    }
    case 'setOrderOfFinish':
      return foldOrderOfFinish(op, index);
    case 'replaceMatchUp':
    case 'replaceStructureState':
    case 'replaceDrawState':
      return foldRecorded(op, index, drawDefinition, context);
    case 'announceRecorded':
      return {};
    default:
      return foldStamp(op, index, drawDefinition, context);
  }
}

type RecordedOp = Extract<OutcomeOp, { op: 'replaceMatchUp' | 'replaceStructureState' | 'replaceDrawState' }>;

/** the name a recorded op and its recording share for the entity it replaces */
export function recordedName(op: RecordedOp): string {
  if (op.op === 'replaceMatchUp') return `matchUp ${op.matchUpId}`;
  return op.op === 'replaceStructureState' ? `structure ${op.structureId}` : `draw ${op.drawId}`;
}

/**
 * RECORDED: apply (`bindResultInputs`) leaves the copy's object graph on the stored entity (`Recording.mirror`); the
 * working view and the shadow take the recorded values as fresh clones.
 */
function foldRecorded(op: RecordedOp, index: DrawIndex, drawDefinition: DrawDefinition, context: FoldContext): Folded {
  const name = recordedName(op);
  let target: object | undefined = drawDefinition;
  let state = op.op === 'replaceMatchUp' ? (op.matchUp as unknown as Record<string, unknown>) : op.state;
  let kept = DRAW_CHILDREN;
  if (op.op === 'replaceMatchUp') {
    target = index.matchUps.get(op.matchUpId);
    kept = MATCHUP_CHILDREN;
  } else if (op.op === 'replaceStructureState') {
    target = index.structures.get(op.structureId) ?? index.groups.get(op.structureId);
    kept = STRUCTURE_CHILDREN;
  }
  if (context.bindResultInputs && op.recording) return op.recording.mirror(drawDefinition, name, target, kept);
  return replaceOwn(target, state, kept, name);
}

/** a dual's lines are matchUps of their own, each written by its own op */
export const MATCHUP_CHILDREN = ['tieMatchUps'];
export const STRUCTURE_CHILDREN = ['matchUps', 'structures'];
export const DRAW_CHILDREN = ['structures'];

/** RECORDED: an entity's own fields replaced by the recorded ones, its children kept; the call's ledger told of its stamp */
function replaceOwn(target: object | undefined, state: Record<string, unknown>, kept: string[], name: string): Folded {
  if (!target) return { error: `recorded: no ${name}` };
  const own = target as Record<string, unknown>;
  const stampedBefore = own.updatedAt;
  for (const key of Object.keys(own)) if (!kept.includes(key) && !(key in state)) delete own[key];
  // a fresh copy for each fold; what is not data among the fields is held by reference (`cloneData`)
  for (const [key, value] of Object.entries(cloneData(state))) if (!kept.includes(key)) own[key] = value;
  if (own.updatedAt !== stampedBefore) getCapturedStamps()?.add(target);
  return {};
}

/** Flush at the result writer's stamp; a remaining unstamped result flushes when its fold completes. */
function flushScoredTime(matchUp: MatchUp, context: FoldContext): void {
  const { pendingScoredTimes, pendingSchedules } = context;
  if (context.timedAtStamp?.delete(matchUp)) applyResultScoredTime(matchUp, context);
  const schedule = pendingSchedules?.get(matchUp);
  if (schedule) {
    matchUp.schedule = schedule;
    pendingSchedules?.delete(matchUp);
  }
  const scoredTime = pendingScoredTimes?.get(matchUp);
  if (scoredTime === undefined) return;
  matchUp.schedule ??= {};
  matchUp.schedule.scoredTime = scoredTime;
  pendingScoredTimes?.delete(matchUp);
}
