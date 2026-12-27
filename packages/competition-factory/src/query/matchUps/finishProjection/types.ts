import type { HydratedMatchUpSchedule, MatchUp, Tournament } from '@Types/tournamentTypes';
import type { ErrorType } from '@Constants/errorConditionConstants';

/** the schedule fields a projection reads */
export type FinishProjectionSchedule = Pick<
  HydratedMatchUpSchedule,
  'averageMinutes' | 'courtId' | 'courtOrder' | 'isoDateString' | 'milliseconds' | 'startTime'
>;

/**
 * The matchUp fields a projection reads. A hydrated matchUp (or a raw one) satisfies it; nothing else on the matchUp
 * is read.
 */
export type FinishProjectionMatchUp = Pick<
  MatchUp,
  | 'collectionId'
  | 'collectionPosition'
  | 'matchUpFormat'
  | 'matchUpId'
  | 'matchUpStatus'
  | 'matchUpType'
  | 'score'
  | 'tieFormat'
  | 'winningSide'
> & {
  eventId?: string;
  schedule?: FinishProjectionSchedule;
  tieMatchUps?: FinishProjectionMatchUp[];
};

/** what an estimate came from */
export type ProjectionBasis = 'points' | 'games' | 'clock' | 'average' | 'tie';

export type FinishAssumptions = {
  /** the chance a player wins a point on their own serve; 0.62 (a hold of about 0.78) when omitted */
  serverPointWin?: number;
  /** minutes a matchUp of its format takes on average; when omitted, the matchUp's own or its timing policy's */
  averageMinutes?: number;
};

export type TieProjection = {
  valueGoal?: number;
  aggregateValue?: boolean;
  /** the value each side holds now */
  banked: [number, number];
  /** the chance the tie is decided by each point in time, in minutes from now, every five minutes */
  decidedBy: { minutes: number; probability: number }[];
  /** for each line still to finish, the chance its result is the one that decides the tie, sorted by matchUpId */
  decidingProbability: { matchUpId: string; probability: number }[];
  /** lines still to be played whose result can no longer change the tie */
  deadMatchUpIds: string[];
  /** the projection of each line still to finish, sorted by matchUpId */
  lines: MatchUpFinishProjection[];
};

export type MatchUpFinishProjection = {
  matchUpId: string;
  basis: ProjectionBasis;
  /** the fewest points that could end it */
  minPointsLeft?: number;
  expectedPointsLeft?: number;
  /** the standard deviation of the points left */
  pointsLeftSpread?: number;
  expectedMinutesLeft: number;
  /** a low and a high figure for the minutes left: about 80% of finishes fall between them */
  range: [number, number];
  /** the chance it ends in the set in play */
  endsThisSet?: number;
  /** 0–1; can go down when a match lengthens */
  fractionComplete: number;
  /** the chance each side wins */
  winProbability?: [number, number];
  /** ISO time, when `now` was given */
  expectedEnd?: string;
  tie?: TieProjection;
};

export type ProjectMatchUpsFinishArgs = {
  matchUps: FinishProjectionMatchUp[];
  /** the moment to project from: an ISO string or epoch milliseconds */
  now?: string | number;
  assumptions?: FinishAssumptions;
  /** when present, a matchUp's average minutes are resolved from the record's timing policies */
  tournamentRecord?: Tournament;
};

/** a line's remaining minutes by who wins it, for the tie clock */
export type ByWinner = { p: number; mean: number; sd: number }[];

export type ProjectOptions = {
  s: number;
  now?: number;
  averageMinutes: (matchUp: FinishProjectionMatchUp) => number;
};

export type ProjectMatchUpsFinishResult = {
  success?: boolean;
  error?: ErrorType;
  /** each matchUp still to finish, in the order they are expected to end */
  projections?: MatchUpFinishProjection[];
  /** the same matchUpIds, in the same order */
  order?: string[];
};
