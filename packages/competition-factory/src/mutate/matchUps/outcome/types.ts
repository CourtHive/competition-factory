import type { MatchUpScheduleRequest, MatchUpsMap, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import type { CallStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import type { ErrorType } from '@Constants/errorConditionConstants';
import type { OutcomeOp, TemporalProjection } from './ops';
import type { RecordDraws } from '@Tools/replayedDraws';
import type { ScoreDomain } from '@Types/policyShapes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { WorkingView } from './overlay';
import type {
  DrawDefinition,
  Event,
  MatchUp,
  MatchUpStatusUnion,
  PositionAssignment,
  Score,
  Tournament,
} from '@Types/tournamentTypes';

/**
 * The outcome pipeline, v2: types.
 *
 * Written from `documentation/docs/concepts/outcome-pipeline.md` and the golden corpus, not from
 * the v1 files. Nothing here is `any`: a request is what the spec's § 1 says a call carries, a
 * refusal is one code with the spec row that raised it, and a view is the read-only answer to every
 * question § 2 asks of the draw before a write.
 */

/** § 1: the flags, after precedence against the scoring policy has been resolved */
export type OutcomeFlags = {
  resetScorecard?: true;
  allowChangePropagation?: boolean;
  propagateExitStatus?: boolean;
  /** Only an explicit choice allowed by policy can change a stored receipt. */
  preserveExitDecision?: true;
  propagateRetirementAsExit: boolean;
  disableScoreValidation?: boolean;
  /** the values a score may take, resolved from the draw's competitionProfile or the scoring policy */
  scoreDomain?: ScoreDomain;
  disableAutoCalc?: boolean;
  enableAutoCalc?: boolean;
  /** set only by the exit propagation cascade; the loser of a produced exit is scored by it */
  propagatingExit?: boolean;
};

/** the score a call carries, as CODES types it; `sets` is the source of truth, the strings are derived */
export type OutcomeScore = Score;

/** § 1: what one call to `setMatchUpStatus` asks for */
export type OutcomeRequest = {
  matchUpId?: string;
  matchUpStatus?: MatchUpStatusUnion;
  /** the call's reasons for its matchUp, keyed, and the reasons it held before the call (`writeStatusReasons`) */
  statusReasons?: CallStatusReasons;
  winningSide?: number;
  score?: OutcomeScore;
  matchUpFormat?: string;
  flags: OutcomeFlags;
  /**
   * The scheduling module validates the schedule. Notes belong to the addressed result.
   * A double exit can forward its note to the awards it creates. A test fixture may
   * carry an object that the writer stores by reference.
   */
  carries?: { schedule?: MatchUpScheduleRequest; notes?: string | { testing?: boolean } };
};

/** § 2: one code, the row of the table that raised it, and what a person or a client needs to see */
export type Refusal = {
  code: string;
  /** the declared constant, so a client comparing `result.error` to it by value still matches */
  error: ErrorType;
  row: number;
  info?: unknown;
  context?: Record<string, unknown>;
  /** fields v1's result carries beside `error`, outside `context` (row 9's `activeDownstream`): returned as v1 returns them */
  extra?: Record<string, unknown>;
  /** the context names the stored matchUp, as v1's `winningSideWithDownstreamDependencies` does (rows 13 and 14) */
  namesMatchUp?: true;
};

/** what the refusal function may ask of the draw; built once per call by `buildOutcomeView` */
export type OutcomeView = {
  hasDrawDefinition: boolean;
  /** The draw whose cross-structure links certify receipts while planning an arrival. */
  drawDefinition?: DrawDefinition;
  /** Resolve the stored feeder of an existing current-side receipt when re-emitting a retained fact. */
  retainedReceiptKey?: (entry: HydratedMatchUp, side: number) => string | undefined;
  /**
   * the draw the view decides on: the structural index (§ 3.1.1), or for a draw it does not cover yet (TEAM) the one
   * hydration; another view of the same draw in the same call reuses it. An index entry shares nested objects with the
   * stored matchUp, so it is read before the call writes, never after.
   */
  inContextDrawMatchUps?: HydratedMatchUp[];
  /** `inContextDrawMatchUps` is the structural index, not a hydration */
  structural?: boolean;
  /** the call's `matchUpFormat` parses (true when none was given) */
  formatRecognized: boolean;
  drawType?: string;
  found: boolean;
  isTeam: boolean;
  /** The stored match is a dual even though its lines are absent in this projection. */
  teamsAsPlayers?: true;
  /** The stored scoring source, including a format inherited from the event. */
  teamWinnerFromLines?: boolean;
  /** this matchUp is a line of a TEAM dual; the dual's id */
  matchUpTieId?: string;
  /** the matchUp is played in a DOUBLE_ELIMINATION Decider structure (read from the links); set once found */
  isDeciderMatchUp?: boolean;
  existing: {
    matchUpStatus?: MatchUpStatusUnion;
    matchUpStatusCode?: string;
    sideStatusCodes?: Record<number, string>;
    winningSide?: number;
    score?: OutcomeScore;
    /** the existing score carries a value (a set with games, or a tiebreak, or points) */
    scoreHasValue: boolean;
    /** `schedule.scoredTime` is present */
    scoredTime: boolean;
    roundPosition?: number;
    collectionId?: string;
    /** the matchUp's own format, resolved up the hierarchy when it has none */
    matchUpFormat?: string;
    /** the format stored ON the matchUp, unresolved: what a write keeps (§ 4) */
    ownMatchUpFormat?: string;
    /** the existing score, under the resolved format, is a valid win */
    validWinningScore: boolean;
    /** the matchUp holds a carried or produced exit: changed at its origin, never here (§ 2 row 20) */
    carriedExit: boolean;
    /** any side holds a `sideExitProvenance` entry, which v1's score write may clear or rescue */
    hasSideExitProvenance: boolean;
  };
  /** what the requested score would decide under the format the call would apply; undefined when nothing */
  impliedWinningSide?: number;
  /** a clear now would leave a propagated exit standing downstream (§ 2 row 10) */
  propagatedExitStands: boolean;
  /** The entered result the activity walk found for this clear. */
  clearBlockedBy?: string;
  /** Identify the entered result for a refused change without turning the change into a clear. */
  blockingResult?: () => string | undefined;
  /** something later depends on this result (§ 3) */
  activeDownstream: boolean;
  declaredWinnerPlayedOn?: boolean;
  /**
   * A malformed round link or a missing edge whose receiver cannot be determined (§ 2 row 21).
   */
  unreadableLink?: { error: ErrorType; info?: unknown; context?: Record<string, unknown> };
  /** § 2 row 6's BYE clause: the call writes a result on a matchUp, or a line of a TEAM dual, that is a BYE */
  resultOppositeABye?: boolean;
  participants: {
    required: boolean;
    count: number;
    /** an exit with one participant may be recorded against the empty side, pending its arrival (§ 2.1) */
    exitAwardable: boolean;
    /** A live loser link feeds the numbered seat awarded this pending exit. */
    awaitsLoser?: boolean;
    requireForScoring: boolean;
    positionsIncomplete?: boolean;
  };
  /** § 2 row 12: the loser of the linked round has already been directed under the previous outcome */
  feedEligibilityBlockedBy?: string;
  /** § 2 row 22: a result recorded downstream fixes whether this outcome is an exit or a played result */
  correctionKindBlockedBy?: string;
  repeatedCarry?: { carried: boolean; next: boolean; corrected?: true };
  /**
   * § 2 row 26: a swap over a FIRST_MATCHUP link would have to place a loser on, or take one off, a fed seat that has
   * played on (v1's `fedLoserPlacementRefusal` and `relabelledPathFeedRefusal`, asked before the swap writes)
   */
  swapMeetsActivePosition?: boolean;
  /**
   * § 2 rows 16, 25 and 27: v1's refusal of the schedule the call carries, as its writer's refusals give it
   * (`addMatchUpScheduleItems` with `validateOnly`, asked against the stored draw, nothing written)
   */
  scheduleRefusal?: {
    error: ErrorType;
    info?: string;
    context?: Record<string, unknown>;
    extra?: Record<string, unknown>;
  };
  /** § 2 row 24: a directing call on a matchUp holding no drawPositions, which v1 refuses before the dispatch */
  missingDrawPositions?: boolean;
  /**
   * § 2 row 24's removal clause: the matchUp (a line's dual) holds no drawPositions and is not ad hoc, which v1's
   * `removeDirectedParticipants` refuses before its first write; asked of the `remove-directed` route after the dispatch
   */
  removalMissingDrawPositions?: boolean;
  /**
   * § 2 row 31: a winner or a loser whose seat is held by somebody else (v1's `heldSeatRefusal`, asked before the first
   * write): the error v1's placement raised, and its context
   */
  heldSeat?: { error: ErrorType; context: Record<string, unknown> };
  /** a line of a dual: what the dual projects once this line is written */
  line?: {
    projectsByeWinner?: boolean;
    /** § 2 row 33: the call's `winningSide` names a side of the dual holding no team (`lineWinnerSeatEmpty`) */
    winnerSeatEmpty?: boolean;
    /** the dual is short of a team: no play on the line, whatever the scoring policy requires */
    missesTeam?: boolean;
    /** Both teams are known. A qualifying place alone does not supply a team. */
    teamsSeated?: boolean;
    /** the dual holds no team at all: nobody is there to be walked over or defaulted */
    withoutTeams?: boolean;
    dualMatchUpId: string;
    dualMatchUpStatus?: MatchUpStatusUnion;
    dualWinningSide?: number;
    /** The line is recorded under a team decision, without directing either team. */
    teamDecisionStands?: boolean;
    /** v1's projected winner: the dual's own where `keepsDualDecision` */
    projectedWinningSide?: number;
    /** an exit or called-off match stands, as does a declared winner until the lines decide */
    keepsDualDecision?: boolean;
    /** the dual's winner is the one its lines projected before this write (`dualKeepsOwnDecision`): row 14 asks of it */
    dualLineDecided?: boolean;
    autoCalcDisabled: boolean;
    /** the dual is tallied by its lines' games or sets (`aggregateValue`, a `scoreValue` or a `setValue`), not by lines won */
    talliedByScore?: boolean;
    /** the dual's score as `updateTieMatchUpScore` tallies it with this line's result in place */
    projectedScore?: OutcomeScore;
    /** the dual's lines with this line's result in place, as its round robin group's tally reads them */
    projectedTieMatchUps?: HydratedMatchUp['tieMatchUps'];
    /** Recount the surviving contributions in the same context as the original tally. */
    scoreAtExit?: (lines: NonNullable<HydratedMatchUp['tieMatchUps']>) => Score | undefined;
    /** the dual's status as `updateTieMatchUpScore` derives it with this line's result in place */
    projectedStatus?: MatchUpStatusUnion;
    /**
     * what `updateTieMatchUpScore` rewrites on the stored dual before its tally, each only where it changes: the
     * sides `ensureSideLineUps` ensures (`ensuredDualSides`) and the tieFormat it copies on; and whether the tieFormat's
     * score is REPORTED (which returns before any tally); and the sides the dual holds once rewritten, whose line-up a
     * deciding line's winning team carries on (`propagateLineUp`)
     */
    dualRewrite: {
      sides?: unknown[];
      tieFormat?: unknown;
      clearsTieFormatId?: true;
      /** The initial tally with the line cleared removes its old aggregate score before the final tally. */
      clearsInitialScore?: true;
      /** the dual holds a copy of the tieFormat it would inherit; an unplayed dual keeps none */
      inheritsTieFormat?: true;
      scoreReported: boolean;
      /** Source sides held when directWinner and directLoser plan the team's line-up carry. */
      sidesInContext?: unknown[];
    };
  };
  /** a TEAM dual's own call: the sides `ensureSideLineUps` writes before its result, present where they change */
  dualSides?: unknown[];
  /** Surviving lines of a dual whose automatic award is being withdrawn. */
  reopenedTally?: (
    target: HydratedMatchUp,
  ) => { winningSide?: number; score: Score; sides?: unknown[]; tieFormat?: unknown } | undefined;
  /** On a direct clear the dual drops a copy of its parent's format. */
  clearsInheritedTieFormat?: true;
  /** A cleared exit counts standing lines in the same call. */
  newExitScore?: Score;
  releasedExit?: {
    result: Pick<OutcomeRequest, 'matchUpStatus' | 'winningSide' | 'score'>;
    line: Pick<NonNullable<OutcomeView['line']>, 'dualMatchUpId' | 'dualRewrite'>;
  };
  /** a TEAM dual under `enableAutoCalc`: the winner its lines project */
  dualProjection?: {
    /** Automatic scoring may replace the caller's score with no score. */
    submittedScore?: Score;
    /** Only the scoring switch was submitted. The lines supply the result. */
    switchStatus?: MatchUpStatusUnion;
    /** A clear restoring automatic scoring takes the line tally after checking the submitted call. */
    onClear?: OutcomeView['releasedExit'];
    projectedWinningSide?: number;
    missingTeams?: boolean;
    score?: OutcomeScore;
    /** no line holds a result: the dual gets no score, and one entered by hand goes */
    unscored?: boolean;
  };
  /** § 5 rule 1: where direction sends a winner, and who is on each side now */
  targets: {
    winnerMatchUpId?: string;
    loserMatchUpId?: string;
    directLoserSeat?: { matchUpId: string; sideNumber: 1 | 2; key: string };
    /** a lucky draw's pre-feed round: nobody advances from it */
    luckyPreFeed: boolean;
    /** A separate advancement has already placed the players from this round. */
    selectionMade?: boolean;
    /** A standing double exit on another feeder reserves this same loser seat. */
    sharedLoserBye?: boolean;
    sideParticipantIds: { 1?: string; 2?: string };
    sideDrawPositions: { 1?: number; 2?: number };
    /**
     * A FIRST_MATCHUP reservation the winner's arrival would make, by the winning side: present only on a draw with
     * such a link. `reserve` names the consolation seat and matchUp v1's `propagateConsolationBye` fills with a propagated BYE;
     * `abstain` is a placement this plan does not make (the other seat held, an advancement) or a withdrawal.
     */
    reservations?: { 1: Reservation; 2: Reservation };
    /** a winner link leaves the structure from this round (a qualifying final's winner is placed in the main draw) */
    winnerLink?: boolean;
    /** A qualifying final with a round of reserved positions instead of a fixed winner match. */
    qualifierRound?: { structureId: string; roundNumber: number };
    /** the loser link, when there is one: its condition and the round it feeds */
    loserLink?: { linkCondition?: string; targetRoundNumber?: number };
    /** a BYE-only target (a FIRST_MATCHUP feed beside a playoff link), where `directParticipants` places a BYE */
    byeTarget?: boolean;
    /** the loserMatchUp's round in its own structure (an FMLC feed lands in round 2) */
    loserMatchUpRoundNumber?: number;
    /** the loserMatchUp's structure and drawPositions: where a kept-out loser's BYE lands */
    loserStructureId?: string;
    /** the drawPosition the loser link feeds in the loser's structure (`positionTargets`) */
    loserTargetDrawPosition?: number;
    /** that stored assignment: free when it holds no participant, BYE or qualifier */
    loserTargetSeat?: {
      free: boolean;
      opponentBye: boolean;
      /** the seat is a BYE already (a FIRST_MATCHUP reservation placed it): a kept-out loser's BYE needs nothing */
      bye: boolean;
      /** that BYE was placed by a propagation (`assignDrawPositionBye`'s marker), which an unwind may take back */
      byeFromPropagation?: boolean;
      /** the matchUp's other seat holds somebody or a BYE: a BYE placed here would advance or meet them */
      opponentHeld: boolean;
      /** the participant the seat holds: a re-entered result finds its loser already there */
      participantId?: string;
    };
    /** the position each side's winner holds in the structure across a winner link (`winnerLinkPosition`) */
    winnerLinkPositions?: { 1?: number; 2?: number };
    /** the free seat each side's winner is assigned across a winner link (`winnerLinkSeat`) */
    winnerLinkSeats?: { 1?: WinnerLinkSeat; 2?: WinnerLinkSeat };
    /** a loser placed opposite a BYE goes on into this matchUp, holding these drawPositions after (planned) */
    loserThroughBye?: ThroughBye;
    /** a carried exit's loser placed opposite a BYE with no clean matchUp beyond it: the BYEs it passes after */
    loserByePassage?: ByePassage;
    /** A plain loser passing a chain of BYEs or a last-round BYE (C20). */
    loserByeTraversal?: ByePassage;
    /**
     * the levels a carried exit goes on to beyond the matchUp it lands in (`propagateExitFrom`): each loser link its
     * carrier crosses next, as v1 directs them from the landing. Read only for a call that may carry; `bounded` when the
     * walk reached v1's `exitLevels` with a level still to go (F9: v2 abstains there)
     */
    carryLevels?: { levels: CarryLevel[]; bounded: boolean };
    /**
     * a double exit's call: the seat the winner target's loser link feeds, which its produced exit leaves nobody to
     * fill (v1's `propagateUnfillableLoserBye`), with the matchUp holding it
     */
    winnerLoserSeat?: WinnerLoserSeat;
    /** the seat the winner's next matchUp feeds its loser to, read where that matchUp holds an exit awaiting an award */
    waitingLoserSeat?: WinnerLoserSeat & { direct?: { matchUpId: string; sideNumber: 1 | 2; key: string } };
    /**
     * a stored double exit the call leaves (`removeDoubleExit`): the call's matchUp and each matchUp on its winner path
     * in its structure, to the final, with the seat each one's loser link feeds, which v1's unwind visits
     */
    unwindLoserSeats?: { matchUpId: string; loserSeat?: WinnerLoserSeat }[];
    /**
     * a double exit's call whose next matchUp holds an exit: the loser seat of the matchUp after it, which a
     * convergence's produced exit leaves unfillable, and the levels a BYE there goes on to
     */
    onwardLoserSeat?: WinnerLoserSeat & { levels?: { levels: CarryLevel[]; bounded: boolean } };
    /**
     * a double exit's call whose loser seat lands on a pending exit (1b): the loser seat of the matchUp the convergence
     * there produces into, which takes a BYE, and the levels a BYE there goes on to
     */
    convergedLoserSeat?: WinnerLoserSeat & { levels?: { levels: CarryLevel[]; bounded: boolean } };
    /**
     * a double exit's call: the loser-link levels beyond the loser matchUp (`own`) and beyond the matchUp holding the
     * seat its produced exit leaves unfillable (`unfillable`), which a BYE placed there goes on to (`byeLevels`)
     */
    byeLevels?: {
      own?: { levels: CarryLevel[]; bounded: boolean };
      unfillable?: { levels: CarryLevel[]; bounded: boolean };
    };
    /**
     * A double exit's call (the BYE chain): the BYEs its loser seats take, walked as v1's
     * `assignDrawPositionBye` recursion sends them, the own seat's first and the unfillable seat's on the draw it leaves.
     * Undefined where the walk meets anything outside that recursion's plain shape
     */
    byeWalk?: { own?: ByeWalk; unfillable?: ByeWalk };
    /** a carry whose first landing links its loser on: that landing's seats, walked as a double exit's */
    landingWalk?: { own?: ByeWalk; unfillable?: ByeWalk };
    /** a winner whose target holds a BYE goes on past it into this matchUp, by the winning side (planned) */
    winnerThroughBye?: { 1?: ThroughBye; 2?: ThroughBye };
    /** the participants seeded in the source structure: a seeded loser placed across a link takes the seed with them */
    seededParticipantIds?: string[];
    /** the loserMatchUp's status before this call: an exit already there converges with the carried one */
    loserMatchUpStatus?: MatchUpStatusUnion;
    /** the loserMatchUp has a result of its own (a score, a winner, COMPLETED or an exit): a relabel carries nothing there */
    loserMatchUpHasResult: boolean;
    /** a side of the loserMatchUp already carries an exit in: a second one there makes a double exit */
    loserMatchUpCarriesExit: boolean;
    loserMatchUpCarriedStatuses: string[];
    /** the loserMatchUp's stored side record: whether it holds reasons and exit provenance */
    loserMatchUpRecord?: { reasons: boolean; provenance: boolean };
    /**
     * a swap's relabel in the source structure (v1's `swapWinnerLoser`): the old winner's and the old loser's
     * positions, the later-round matchUps holding either (read from the stored draw), whether any carries exit
     * provenance or an exit status, and whether the structure has any link out of it (then the swap relabels downstream)
     */
    swap?: {
      positionA: number;
      positionB?: number;
      pathMatchUpIds: string[];
      pathCarriesExit: boolean;
      linkedOut: boolean;
      /**
       * the relabel downstream, when it is plannable: the seats in other structures whose occupant changes identity
       * (the old winner's becomes the old loser's and the reverse), every such structure a plain loser link's target from
       * this one. Undefined when the structure links out otherwise, is fed by a link itself, or a participant stands
       * anywhere else
       */
      relabels?: { structureId: string; drawPosition: number; participantId: string }[];
      /** One later loss on the swapped path must be seated or replaced by a BYE as part of the swap. */
      changedFeed?: {
        feederId: string;
        eligibleAfter: boolean;
        relabels: { structureId: string; drawPosition: number; participantId: string }[];
      };
    };
    /**
     * The loserMatchUp is a single exit already decided for the seat the loser arrives in, with a result
     * recorded below it. A carried exit arriving there is carried past it, as past a BYE, rather than converging.
     */
    loserMatchUpDecidedForArrival: boolean;
    /** a side of the loserMatchUp carries THIS matchUp's exit in: a relabel to a played result withdraws it */
    loserMatchUpCarriesSourceExit: boolean;
    /**
     * the loserMatchUp holds the carry THIS matchUp made there and nothing else: the carried exit, awarded to
     * the side opposite the carrier (somebody, or nobody yet), this matchUp's entry its only provenance, no loser link
     * out of it, and nothing played on from it (the next matchUp to be played with no result). A relabel to the other
     * exit rewrites it in place and the same exit again leaves it (v1's `relabelsTheCarry`, `withdrawable`); a carry
     * played on from stands as it was, which is a result of its own here
     */
    loserMatchUpCarryHeld: boolean;
    /** the winnerMatchUp, for what a double exit produces there */
    winner?: {
      structureId?: string;
      roundNumber?: number;
      roundPosition?: number;
      matchUpStatus?: MatchUpStatusUnion;
      carriesExit: boolean;
      /** the exit statuses already carried in, one per side that holds one */
      carriedStatuses: string[];
      /** a winner or a set with games: what a decider must lose when it is reset */
      holdsResult: boolean;
      /** a side of the winner's target is a BYE: the winner would be sent on past it (a cascade) */
      hasBye: boolean;
      /** the target's stored drawPositions, numbers only */
      drawPositions: number[];
    };
    /** this matchUp's own place, and the matchUp counts of its round and the next, in its structure */
    source: {
      structureId?: string;
      roundNumber?: number;
      roundPosition?: number;
      roundMatchUpCount: number;
      nextRoundMatchUpCount: number;
    };
    loserMatchUpDrawPositions?: number[];
    /** wins each side's drawPosition holds in this structure, this matchUp left out */
    priorWins: { 1: number; 2: number };
    priorWinsBefore: { 1: number; 2: number };
    /** losses each side's participant holds in the draw, this matchUp and its winnerMatchUp left out */
    priorLosses: { 1: number; 2: number };
  };
  /** § 3: facts the routes ask */
  /** The score writer's selected RR, ad hoc or lucky tally scope, planned as setParticipantResults. */
  group?: {
    /** the round robin's container, or the ad hoc structure itself: the top-level structure a write stamps (F2 (i)) */
    containerStructureId: string;
    structureId: string;
    matchUps: HydratedMatchUp[];
    positionAssignments: PositionAssignment[];
    matchUpFormat?: string;
    policyDefinitions?: PolicyDefinitions;
    /** an ad hoc structure: its assignments are its roster, every entrant on it tallied and none added or removed */
    adHoc?: boolean;
    /** an ad hoc roster stored before 8.0.0, brought into shape by this write (`shapedAdHocRoster`): the list it takes */
    roster?: PositionAssignment[];
  };
  draw: {
    isAdHoc: boolean;
    /** a dual in a round-robin container (§ 3 `team round robin`) */
    teamRoundRobin: boolean;
    /** the matchUp's drawPositions include a BYE assignment (§ 3 `BYE`) */
    includesBye: boolean;
    /** a line whose last set format is timed: the score survives a status that would otherwise remove it */
    timedTie: boolean;
    rotatingPartners?: boolean;
    /** a competition policy processed per matchUp: v1 updates ratings on a result (`processCompetitionMatchUp`) */
    perMatchUpCompetition?: boolean;
    /**
     * Policy codes for defaulted matches with an incomplete assignment.
     */
    incompleteAssignmentCodes?: string[];
    /**
     * the progression policy's `doubleExitPropagateBye` as v1 reads it (`propagatesByeOnDoubleExit`): off, a double
     * exit's loser seat shows its produced exit instead of a BYE (`seatShowsBye`)
     */
    propagatesByeOnDoubleExit?: boolean;
    /** Clearing a qualifying final whose winner link feeds no DRAW still returns qualifierRemoved. */
    unlinkedQualifierRemoval?: boolean;
    /** the progression policy seats a qualifying final's winner in MAIN as the result is entered (`placeQualifier`) */
    autoPlacesQualifiers?: boolean;
    autoRemovesQualifiers?: boolean;
    /** a changed winner takes the main draw place of the winner they replace (`replaceQualifier`) */
    autoReplacesQualifiers?: boolean;
    /** v1's score write updates a tally here (`updateTallyIfNeeded`): a round-robin container, ad hoc, or lucky */
    tallied: boolean;
    /** a lucky-based draw (LUCKY_DRAW, ADAPTIVE): a double exit there produces nothing (`doubleExitAdvancement`) */
    luckyBased?: boolean;
    /** Whether the relationships on the index were already present on the stored draw. */
    storesEdges: boolean;
    /**
     * the matchUp's structure feeds its playoffs by finishing position (WIN_RATIO): v1 answers a winner cleared or
     * changed there with the playoff structures it reaches (`checkConnectedStructures`), a read of the whole structure
     */
    winRatio?: boolean;
    /** the draw is one structure with no links: a WIN_RATIO structure's finished standings feed nothing */
    standsAlone?: boolean;
  };
};

/** § 3: the one route a call takes once the refusals have passed */
export type Route =
  | 'swap' // allowChangePropagation with a different winner: swapWinnerLoser
  | 'winner' // attemptToSetWinningSide: write the result, then direct
  | 'line-score' // a line of a dual that is being rescored: write the score, the dual recomputes
  | 'remove-directed' // a score or status without a winner over a decided matchUp: take the direction back
  | 'noop' // already in the requested double exit, or a clear of a BYE: nothing changes
  | 'only-score' // a winner exists and the status is directing: write the score
  | 'completed-to-double-exit' // remove the directed participants, then advance the double exit
  | 'existing-winner-removed' // a winner exists, the status is not directing: take the direction back
  | 'clear' // a non-directing status: clear the score
  | 'bye' // the BYE path
  | 'double-exit' // clear the score, then advance the double exit (planProducedExit)
  | 'team-round-robin' // a dual in a round-robin container: write the score
  | 'propagating' // propagateExitStatus: write the score
  | 'clear-score' // nothing else matched: the score is removed
  | 'apply-values' // downstream is active: write the values without re-directing
  | 'refused'; // § 3's own refusals, v2's since S7 (`refuseRoute`): a BYE without a seat (row 28), the fallthrough (row 6)

/** § 4: what the matchUp itself holds once the write has landed */
export type MatchUpWrite = {
  processCodes?: string[];
  /** The v1 write resets the result through the shared fixture. */
  resetsScore?: true;
  /** Ignore the submitted empty object even when no reset is due. */
  omitsScore?: true;
  /** A dual's lines take over again and hold no result. The score it held goes. */
  dropsScore?: true;
  /** The v1 write removes the winner. */
  removesWinningSide?: true;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  scoreStringSide1?: string;
  scoreStringSide2?: string;
  sets?: unknown[];
  matchUpFormat?: string;
  scoredTime: boolean;
};

export type BuildViewArgs = {
  /** The working draw represents each team as a single player. */
  teamsAsPlayers?: true;
  /** A line clear withdraws the dual's direction even when other lines leave a tally. */
  clearingDirection?: boolean;
  force?: boolean;
  /** Private planning mode; it grants no runtime ownership. */
  clockFree?: boolean;
  temporal?: TemporalProjection;
  tournamentRecord?: Tournament;
  /** every record the call names (the engine hands a call every record it holds); `tournamentRecord` is one of them */
  tournamentRecords?: { [tournamentId: string]: Tournament };
  drawDefinition?: DrawDefinition;
  policyDefinitions?: PolicyDefinitions;
  /** the caller's map of the draw (`setMatchUpStatus` builds one for the whole call), so the view does not build its own */
  matchUpsMap?: MatchUpsMap;
  /** a view of this draw already taken in this call (the line's, for its dual's view), so the view takes no other */
  inContextDrawMatchUps?: HydratedMatchUp[];
  /** `inContextDrawMatchUps` is the structural index */
  structural?: boolean;
  event?: Event;
  request: OutcomeRequest;
  /** RECORDED: v1's whole write for this call, run on a copy of the record (`plan/recordedCall.ts`) */
  writeOnCopy?: WriteOnCopy;
  /**
   * RECORDED: runs the cascade recorder's write on a copy with its random draws kept, so that v1's run on the stored
   * record, where it follows, is handed the same draws (`tools/replayedDraws.ts`); not given it, it records nothing.
   * `writeOnCopy` keeps its own.
   */
  recordDraws?: RecordDraws;
  /**
   * RECORDED, with no captured instant: whether v1's run on the stored record read the clock exactly as its run on
   * the copy did (`tools/replayedInstants.ts`); `differential` asks it of a call recorded whole.
   */
  instantsExact?: () => boolean;
};

/**
 * the record a recorder copies: what a call is handed. `tournamentRecords` is there only for a call that names more
 * than one: every record it names, copied with the call's own, which it holds as the copy of its entry
 */
export type RecordCopy = {
  tournamentRecords?: { [tournamentId: string]: Tournament };
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  event?: Event;
};

/**
 * RECORDED: `setMatchUpStatus`'s own v1 write (`runV1`) on `copy`, with the call's parameters, and what it returned:
 * the call's whole answer, warnings included. Undefined where the call cannot be run on a copy (a record it names is
 * not in the copy).
 */
export type WriteOnCopy = (copy: RecordCopy, changed?: () => Iterable<MatchUp>) => ResultType | undefined;

/** § 5 rule 1: what direction must have done once the route has written */
/** F2: what the loser's matchUp holds once a relabel withdraws the exit carried there */
export type WithdrawnCarry = { matchUpStatus: MatchUpStatusUnion; loserWins: boolean };

export type DirectionPlan = {
  winner?: { matchUpId: string; participantId?: string };
  /** the exit a double exit produces in the matchUp it feeds, in its own structure; `winningSide` is
   * the side it is awarded to once that side is occupied (pending, and unawarded, until then) */
  produced?: { matchUpId: string; matchUpStatus: MatchUpStatusUnion; winningSide: 1 | 2 };
  /** a final's decider, settled once the final's winner changes (spec § 5 effect 5) */
  decider?: { matchUpId: string; matchUpStatus: MatchUpStatusUnion };
  /** the double exit a produced exit makes where an exit already stands, with no winner */
  converged?: {
    matchUpId: string;
    matchUpStatus: MatchUpStatusUnion;
  };
  /** the loser stands in `matchUpId` (`arrives`), or must not (a first-match-loser feed with prior wins) */
  loser?: {
    matchUpId: string;
    participantId: string;
    arrives: boolean;
    /** A winner re-entry leaves this source's existing carry on the seated loser. */
    retainedCarry?: true;
    /** when the loser is kept out of an FMLC feed: the propagated BYE that takes their place */
    bye?: { structureId: string; drawPosition: number };
    /** the exit the loser carries into the target, which the side opposite them wins */
    exit?: MatchUpStatusUnion;
    /** the double exit the carried exit makes where an exit already stands */
    converged?: MatchUpStatusUnion;
    /** the exit the loser carries past a matchUp already decided for their seat, onward */
    carriedPast?: MatchUpStatusUnion;
    /**
     * F2: a relabel to a played result withdraws the exit this matchUp carried there. Alone, the target is left
     * undecided; CONVERGED with another exit, it re-derives to that exit, which the loser now wins.
     */
    withdrawn?: WithdrawnCarry;
  };
};

/** a winner's FIRST_MATCHUP reservation, as the view reads it (see `targets.reservations`) */
export type Reservation =
  | { kind: 'none' }
  | { kind: 'abstain' }
  | {
      kind: 'reserve';
      structureId: string;
      drawPosition: number;
      matchUpId: string;
      /** the consolation matchUp's drawPositions: a loser this call places among them meets the BYE (a cascade) */
      drawPositions: number[];
    };

/** the matchUp a participant placed opposite a BYE goes on into, and its drawPositions once they are there */
export type ThroughBye = {
  matchUpId: string;
  drawPositions: number[];
  /** the BYE-held matchUps the position passes after this one, to the structure's last round (`unwoundThrough`) */
  onward?: ThroughBye[];
};

/**
 * One seat's BYE and all it sends on, as v1's `assignDrawPositionBye` recursion writes them (the BYE chain):
 * the seats given a BYE, in the order v1 announces their structures' assignments (the deepest first), and the matchUps
 * written, in v1's order: made a BYE (`setMatchUpStatusBYE`) or given an advanced position (`advanceWinner`). `named`:
 * whether v1 names the event for that write
 */
export type ByeWalk = {
  assigns: { structureId: string; drawPosition: number; matchUpId: string; named: boolean }[];
  writes: (
    { kind: 'bye'; matchUpId: string; named: boolean } | { kind: 'advance'; matchUpId: string; drawPositions: number[] }
  )[];
  /** every matchUp the walk touched */
  matchUpIds: string[];
};

/**
 * RULE 1 again: a BYE passed where what lies beyond is no clean matchUp. The carrier goes on through each
 * BYE-held matchUp their position already stands in (`findAdvancementMatchUp`), each recording the carry beside its BYE,
 * until a clean matchUp, where the exit lands, or the structure's last round, where the carry stops
 */
export type ByePassage = {
  /** the BYE matchUps past the first, in order */
  byes: string[];
  /** the clean matchUp the passage ends in, with the positions it holds after; none at the structure's last round */
  through?: ThroughBye;
};

/** the seat a matchUp's loser link feeds, as `positionTargets` gives it, and what holds it */
export type WinnerLoserSeat = {
  /** Loser seat of the next match when two BYEs sent a BYE on. */
  advancedLoser?: WinnerLoserSeat;
  /** Another linked BYE still occupies this seat when its peer reopens. */
  sharedBye?: boolean;
  matchUpId: string;
  structureId: string;
  drawPosition: number;
  linkCondition?: string;
  seat?: {
    free: boolean;
    opponentBye: boolean;
    opponentHeld: boolean;
    bye?: boolean;
    byeFromPropagation?: boolean;
    /** exact original propagated opposite BYE; the requested empty seat passed the canonical activity check */
    standingBye?: { opponentDrawPosition: number };
  };
  /** Canonical LOSER seat of the one foreign double origin carried by this target. */
  foreignProducedSeat?: {
    sourceMatchUpId: string;
    matchUpId: string;
    structureId: string;
    drawPosition: number;
    linkCondition?: string;
  };
  /** the positions the matchUp holding the seat already stands with */
  drawPositions: number[];
  matchUpStatus?: MatchUpStatusUnion;
  hasResult: boolean;
  /** the matchUp holding the seat links its own loser on: the seat that link feeds, read as the call found it */
  beyond?: WinnerLoserSeat;
};

/** one further level of a carried exit: the seat the carrier is placed on across the landing's loser link */
export type CarryLevel = {
  directLoserSeat?: OutcomeView['targets']['directLoserSeat'];
  /** the landing the carrier loses, whose loser link this level crosses */
  fromMatchUpId: string;
  /** the matchUp the carrier lands in at this level */
  matchUpId: string;
  structureId: string;
  drawPosition: number;
  linkCondition?: string;
  /** `bye`: the seat holds a BYE already */
  seat?: { free: boolean; opponentBye: boolean; opponentHeld: boolean; bye?: boolean };
  matchUpStatus?: MatchUpStatusUnion;
  hasResult: boolean;
  carriesExit: boolean;
  record?: { reasons: boolean; provenance: boolean };
  /** a BYE opposite the seat: the matchUp beyond it the carrier goes on into, with the positions it holds after (RULE 1) */
  through?: ThroughBye;
  /** a BYE opposite the seat with no clean matchUp beyond it: the BYEs passed after it, and where they end */
  passage?: ByePassage;
  /** a single exit standing there that links its loser on: the seats the convergence's double exit takes */
  walk?: { own?: ByeWalk; unfillable?: ByeWalk };
};

/**
 * Why a call is not planned as ops (plan.ts): a plan is COMPLETE only when every write the call makes is an op v2
 * holds; otherwise `planOutcome` ABSTAINS, naming the reason, and the call stays v1's whole (executor plan § 3.7,
 * fail-closed). Each reason is a shape a later slice took on, and the abstention tally (`abstain:<reason>`) is the work
 * list. Every member is named in the spec's § 7.2 (`verify:outcome-spec`).
 */
export type AbstainReason =
  | 'route' // a route S1 does not plan as ops
  | 'winner' // a winner taken away or changed: unwinding what it directed (S4)
  | 'loser' // the loser has somewhere to go: a loser link (S3)
  | 'link' // the winner goes into another structure (S3)
  | 'cascade' // the winner's target holds a BYE, an exit or a result: the winner goes on, or meets it (S5)
  | 'exit' // an exit status, before or after: provenance and the cascade (S5)
  | 'status-codes' // the client's positional codes, split into side codes at the write
  | 'provenance' // the matchUp holds provenance the score write may clear or rescue
  | 'team' // a dual or a line: tieMatchUps and auto-calc (S7)
  | 'tallied' // a round robin, ad hoc or lucky structure: the tally (S3)
  | 'schedule' // the call carries a schedule (§ 3.5.8)
  | 'notes' // the call carries notes
  | 'no-record' // the draw is not held in the tournament record's events: nothing to fold the plan into
  | 'settle'; // a settle pass has work on the working view (S2's has-work predicates, `settleWork.ts`)

/** which of the allowlist's shapes a complete plan is: `local` (the matchUp's own result) or the first `direction` */
export type PlanShape = 'local' | 'direction';
export type OutcomePlan =
  | {
      ops: OutcomeOp[];
      shape: PlanShape;
      abstain?: undefined;
      /** RECORDED: what v1 returned for the whole call it wrote on a copy, which the owned call returns */
      recordedResult?: ResultType;
    }
  | { abstain: AbstainReason; ops?: undefined; shape?: undefined };

/**
 * The view of the draw as `ops` leave it, with the direction a route plans on it: the working view (§ 3.2) folded and
 * read again, on the call's one hydration (the structural index re-indexed where the ops touched it). How a plan composes
 * one step on another (a result turned into a double exit plans the double exit on the draw its removal leaves).
 */
/** the dual's own call a deciding line makes, planned on a view of the dual (`decide.ts` `decidedDualCall`) */
export type DualCall = {
  asPlayers?: PlanArgs['asPlayers'];
  request: OutcomeRequest;
  direction?: DirectionPlan;
  rebuild?: RebuildView;
  write?: MatchUpWrite;
  view: OutcomeView;
  route?: Route;
};

export type RebuildView = (
  ops: OutcomeOp[],
  route: Route,
) => { view: OutcomeView; direction?: DirectionPlan } | undefined;

/** A fresh private cursor rooted at this planning call's entry; the supplied prefix is folded once. */
export type ProjectOutcome = (prefix: OutcomeOp[]) => WorkingView | undefined;

/**
 * Another matchUp of the draw read as a double exit's call at `matchUpStatus`, once `prefix` is folded: a converged
 * landing's own targets as v1 reads them after its writes (`serveConvergedLoserLink`'s refresh), and that cursor.
 */
export type LandingView = (
  prefix: OutcomeOp[],
  matchUpId: string,
  matchUpStatus: MatchUpStatusUnion,
) => { view: OutcomeView; working: WorkingView } | undefined;

/** Admission is incomplete until the builder certifies these seats at their actual write phase. */
export type SeatObligation = { kind: 'double-exit-seats'; targetMatchUpId?: string };

/**
 * `planOutcome`'s arguments (plan.ts): the call planned against its view, what `planWrite` and `planDirection` decided
 * for it, and the composition points a plan folds one step on another with.
 */
export type PlanArgs = {
  /** Plan a complete call after these ops. An outer dual leaves its lines to the caller. */
  step?: (prefix: OutcomeOp[], request: OutcomeRequest, options?: { outerDual?: true }) => OutcomePlan | undefined;
  force?: boolean;
  recordDraws?: RecordDraws;
  clockFree?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  direction?: DirectionPlan;
  request: OutcomeRequest;
  write?: MatchUpWrite;
  view: OutcomeView;
  route?: Route;
  rebuild?: RebuildView;
  /** Current stored state for ordered subprograms; does not reroute or repeat admission. */
  project?: ProjectOutcome;
  /** A converged landing's view on the cursor (1b, L2). */
  landing?: LandingView;
  /** RECORDED: v1's whole write for the call, read on a copy of the record (`plan/recordedCall.ts`). */
  recordWhole?: () => { ops: OutcomeOp[]; written: ResultType } | undefined;
  /** This team match's own call, planned as if its teams were players: complete but for its lines and line-ups. */
  asPlayers?: () => OutcomePlan | undefined;
  /** the dual's call a deciding line makes */
  dual?: DualCall;
  /** this call is a deciding line's dual, planned as part of the line's plan: its TEAM shape is the line's to vet */
  outerDual?: true;
  /** the dual as it stood before the result this call replaces was withdrawn */
  corrected?: OutcomeView;
  /**
   * whether ops leave a settle pass work on the view they leave (`decide.ts` `carrySettles`): C27's whole-or-nothing, and
   * what a whole-call recording is asked for and held to
   */
  settles?: (ops: OutcomeOp[]) => boolean;
};

/** the arguments the exit shapes read (plan.ts `exitReason`): a plan's, without the record and the dual */
export type ExitReasonArgs = Pick<
  PlanArgs,
  'drawDefinition' | 'request' | 'view' | 'route' | 'write' | 'direction' | 'rebuild' | 'outerDual' | 'landing'
>;

/** a seat across a winner link; `unfilled` counts the target matchUp's unfilled seats, this one among them */
export type WinnerLinkSeat = { structureId: string; drawPosition: number; participantId: string; unfilled: number };
