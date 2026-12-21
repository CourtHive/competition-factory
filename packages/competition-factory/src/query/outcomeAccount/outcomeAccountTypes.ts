import type { MatchUpStatusUnion } from '@Types/tournamentTypes';

/** where a matchUp is, in words a schedule or a bracket would use */
export type AccountPlace = {
  structureName?: string;
  structureId: string;
  roundPosition?: number;
  roundNumber?: number;
  roundName?: string;
  matchUpId: string;
  stage?: string;
  /** a line of a dual: the dual it belongs to, and which line */
  collectionPosition?: number;
  collectionName?: string;
  collectionId?: string;
  dualMatchUpId?: string;
};

export type SeatState = {
  /** the participants of the line-up stored on this side, in stored order */
  lineUp?: string[];
  /** which line each player of the line-up is assigned to, as one comparable string */
  lineUpAssignments?: string;
  participantId?: string;
  drawPosition?: number;
  sideNumber: number;
  bye?: boolean;
  qualifier?: boolean;
};

export type MatchUpState = AccountPlace & {
  matchUpStatus?: MatchUpStatusUnion;
  winnerMatchUpId?: string;
  loserMatchUpId?: string;
  winningSide?: number;
  matchUpType?: string;
  sides: SeatState[];
  /** as side 1 reads it, and as side 2 reads it */
  scoreSide2?: string;
  score?: string;
};

export type GroupStanding = { participantId: string; order: number };
export type GroupState = {
  /** final when every expected meeting has a result; otherwise the order so far */
  standing: GroupStanding[];
  structureName?: string;
  structureId: string;
  complete: boolean;
};

/** the state an account compares: one reading before the call and one after */
export type OutcomeSnapshot = {
  matchUps: Record<string, MatchUpState>;
  groups: Record<string, GroupState>;
  /** team participantId by individual participantId, where a participant is on exactly one team of the draw's event */
  teamOf: Record<string, string>;
};

export type ResultState = {
  /** The winning side is reserved for a qualifier whose identity is still unknown. */
  winnerIsQualifier?: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  /** as side 1 reads it, and as side 2 reads it */
  scoreSide2?: string;
  score?: string;
};

/**
 * How one event follows from another: a participant crossing a link, a participant or a BYE going on through a BYE, a
 * line deciding its dual, a result that leaves a later matchUp with no opponent to come, a result taken back, a
 * result that settles a group, or a matchUp's seats reordered when another seat changed.
 */
export type CauseRule = 'winner-link' | 'loser-link' | 'bye' | 'line' | 'exit' | 'withdrawal' | 'group' | 'reseat';

/** why an event happened: the call itself, or another event of the same account */
export type AccountCause =
  { kind: 'request' } | { kind: 'event'; eventId: number; rule: CauseRule } | { kind: 'unknown' };

type EventBase = { id: number; cause: AccountCause };

export type AccountEvent = EventBase &
  (
    | { type: 'resultEntered'; place: AccountPlace; result: ResultState; winnerId?: string; loserId?: string }
    | { type: 'scoreUpdated'; place: AccountPlace; result: ResultState }
    | { type: 'resultCleared'; place: AccountPlace; previous: ResultState }
    | {
        type: 'resultChanged';
        previousWinnerId?: string;
        previous: ResultState;
        result: ResultState;
        place: AccountPlace;
        winnerId?: string;
        loserId?: string;
      }
    | {
        type: 'participantPlaced';
        link?: 'winner' | 'loser';
        participantId: string;
        from?: AccountPlace;
        place: AccountPlace;
        sideNumber: number;
      }
    | { type: 'participantRemoved'; place: AccountPlace; sideNumber: number; participantId: string }
    | {
        /** the same participant, still in the matchUp, on the other side */
        type: 'participantMovedSide';
        fromSideNumber: number;
        participantId: string;
        place: AccountPlace;
        sideNumber: number;
      }
    | { type: 'byePlaced'; place: AccountPlace; sideNumber: number; from?: AccountPlace; link?: 'winner' | 'loser' }
    | { type: 'byeRemoved'; place: AccountPlace; sideNumber: number }
    | {
        type: 'lineUpPlaced';
        /** the team every player of the line-up belongs to, when there is exactly one */
        lineUpTeamId?: string;
        /** the team seated on the side, when one is */
        seatedTeamId?: string;
        participantIds: string[];
        place: AccountPlace;
        sideNumber: number;
      }
    | { type: 'lineUpRemoved'; place: AccountPlace; sideNumber: number; lineUpTeamId?: string; seatedTeamId?: string }
    | {
        /** the side's team left or changed and the line-up stored there stayed as it was */
        type: 'lineUpLeftBehind';
        participantIds: string[];
        lineUpTeamId?: string;
        seatedTeamId?: string;
        place: AccountPlace;
        sideNumber: number;
      }
    | {
        /** the same players, assigned to other lines */
        type: 'lineUpRearranged';
        lineUpTeamId?: string;
        seatedTeamId?: string;
        place: AccountPlace;
        sideNumber: number;
      }
    | { type: 'groupCompleted'; structureId: string; structureName?: string; standing: GroupStanding[] }
    | { type: 'groupReopened'; structureId: string; structureName?: string; standing: GroupStanding[] }
    | { type: 'groupOrderChanged'; structureId: string; structureName?: string; standing: GroupStanding[] }
    | { type: 'nothingChanged' }
  );

export type AccountEventType = AccountEvent['type'];

/** what one call did, as data: ids and places, no names and no prose */
export type OutcomeAccount = {
  request: { matchUpId: string; drawId?: string; matchUpStatus?: MatchUpStatusUnion; winningSide?: number };
  events: AccountEvent[];
  version: 1;
};
