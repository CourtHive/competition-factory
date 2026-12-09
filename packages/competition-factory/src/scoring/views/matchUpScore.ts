import { formatForSet, withPointsInTiebreakFields } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { parse, ParsedFormat } from '@Helpers/matchUpFormatCode/parse';
import { generateScoreString } from './generateScoreString';
import { isString } from '@Tools/objects';
import {
  decidedOutsideContext,
  overtimeLayout,
  overtimeResultString,
  overtimeScoreContext,
  scoringPeriod,
} from '@Helpers/matchUpFormatCode/overtimeContext';

// constants and types
import type { MatchUpStatusUnion, Score, Set as ScoreSet } from '@Types/tournamentTypes';
import type { FormatStructure, OvertimeScoreContext, ScoringPeriod } from '@Types/scoring/types';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

/** a score as a caller hands it: stored, or a generated outcome's, with the overtime record a caller may give */
type IncomingScore = Omit<Score, 'scoreStringSide1' | 'scoreStringSide2'> & {
  overtime?: Partial<OvertimeScoreContext>;
};

/** a set as the score is returned: an overtime format's sets carry their phase and period */
type StampedSet = ScoreSet & Partial<ScoringPeriod>;

type MatchUpScoreArgs = {
  matchUpStatus?: MatchUpStatusUnion;
  score?: IncomingScore | null;
  matchUpFormat?: string;
  winningSide?: number;
  setTBlast?: boolean;
};

/** the score handed in, its sets canonicalised and stamped, with both sides' score strings */
export type MatchUpScoreResult = {
  score: Omit<IncomingScore, 'overtime' | 'sets'> & {
    overtime?: Partial<OvertimeScoreContext>;
    scoreStringSide1?: string;
    scoreStringSide2?: string;
    sets: StampedSet[];
  };
};

export function matchUpScore(params: MatchUpScoreArgs): MatchUpScoreResult {
  const { matchUpFormat, matchUpStatus, winningSide, score, setTBlast } = params;
  // callers read `score`, so an absent score is returned there too
  if (!score) return { score: { sets: [] } };

  // The write path canonicalises a tiebreak-only set: its points live in the tiebreak fields. A set that
  // arrived with them in the game fields was stored that way, printed `[10-8]` here, and then hydrated to
  // `1-0` with the points gone (G3, 2026-10-02). The format is parsed only when there are sets to read.
  const parsedFormat = score.sets?.length && matchUpFormat ? parse(matchUpFormat) : undefined;
  const sets = (score.sets ?? []).map((set: ScoreSet) =>
    withPointsInTiebreakFields(set, formatForSet(parsedFormat, set?.setNumber)),
  );

  let scoreStringSide1 = sideScoreString({
    winnerFirst: false,
    matchUpFormat,
    matchUpStatus,
    setTBlast,
    sets,
  });

  let scoreStringSide2 = sideScoreString({
    winnerFirst: false,
    reversed: true,
    matchUpFormat,
    matchUpStatus,
    setTBlast,
    sets,
  });

  const winnerPerspective = sideScoreString({
    matchUpFormat,
    matchUpStatus,
    winningSide,
    setTBlast,
    sets,
  });

  const loserPerspective = scoreStringSide1 === winnerPerspective ? scoreStringSide2 : scoreStringSide1;

  if (winningSide) {
    scoreStringSide1 = winningSide === 1 ? winnerPerspective : loserPerspective;
    scoreStringSide2 = winningSide === 2 ? winnerPerspective : loserPerspective;
  }

  // DECISION: carry forward every non-derived attribute of the incoming score
  // WHY: only sets and the two score strings are derived here. Returning just those three made the
  // returned object look like a complete score while silently dropping anything else the caller had
  // set — e.g. score.side1PointScore on an in-progress matchUp — so a caller assigning the result
  // over its own score lost data. Spreading keeps `score` in, `score` out. See competition-factory#4564.
  const stamped = overtimeStamped({ parsedFormat, sets, matchUpStatus, incoming: score.overtime });
  if (!stamped.overtime && score.overtime?.decidedIn === 'EXTERNAL' && matchUpStatus === COMPLETED) {
    // a result decided outside its score in a format without overtime (standings phase 2 § 1.1)
    const aggregate = !!(parsedFormat?.aggregate || parsedFormat?.setFormat?.combinedPointTotal);
    const decidedBy = score.overtime.decidedBy;
    stamped.overtime = decidedOutsideContext({
      sets,
      decidedBy,
      aggregate,
      setScores: scoreStringSide1,
    });
  }
  return { score: { ...score, ...stamped, scoreStringSide1, scoreStringSide2 } };
}

// generateScoreString refuses only missing sets, and the sets here are always an array: its result is the string
function sideScoreString(params: Parameters<typeof generateScoreString>[0]): string {
  const scoreString = generateScoreString(params);
  return isString(scoreString) ? scoreString : '';
}

/**
 * An overtime format's score, stamped by the write path as the scoring engine's records are: each set's phase and
 * period, and `score.overtime` (aggregate, deciding score, decidedIn) with its display string. A score entered in the
 * dialog reached setMatchUpStatus with neither. A result decided externally keeps its `decidedIn: 'EXTERNAL'` and
 * `decidedBy`, which no score can derive. Any other format is returned untouched.
 */
function overtimeStamped({
  parsedFormat,
  sets,
  matchUpStatus,
  incoming,
}: {
  parsedFormat?: ParsedFormat;
  sets: ScoreSet[];
  matchUpStatus?: MatchUpStatusUnion;
  incoming?: Partial<OvertimeScoreContext>;
}): { sets: StampedSet[]; overtime?: OvertimeScoreContext } {
  const layout = parsedFormat && overtimeLayout(parsedFormat as FormatStructure);
  if (!layout) return { sets };

  // setNumber is optional: an unnumbered set is the period its position names. A set past the format's last period
  // has none (validateScore refuses such a score before it is stamped); it is numbered by its position all the same
  const phased = sets.map((set, index) => {
    const setNumber = set?.setNumber ?? index + 1;
    const period = scoringPeriod(layout, setNumber);
    return period ? { ...set, setNumber, ...period } : { ...set, setNumber };
  });
  const context = overtimeScoreContext(parsedFormat as FormatStructure, phased, matchUpStatus ?? '');
  if (!context) return { sets: phased };

  const external = incoming?.decidedIn === 'EXTERNAL' && matchUpStatus === COMPLETED;
  const overtime: OvertimeScoreContext = external
    ? { ...context, decidedIn: 'EXTERNAL', ...(incoming?.decidedBy ? { decidedBy: incoming.decidedBy } : {}) }
    : context;
  return { sets: phased, overtime: { ...overtime, scoreString: overtimeResultString(overtime) } };
}
