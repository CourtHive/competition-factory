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
import type { FormatStructure, OvertimeScoreContext, SetScore } from '@Types/scoring/types';
import type { MatchUpStatusUnion, Set as ScoreSet } from '@Types/tournamentTypes';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

export function matchUpScore(params) {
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

  let scoreStringSide1 = generateScoreString({
    winnerFirst: false,
    matchUpFormat,
    matchUpStatus,
    setTBlast,
    sets,
  });

  let scoreStringSide2 = generateScoreString({
    winnerFirst: false,
    reversed: true,
    matchUpFormat,
    matchUpStatus,
    setTBlast,
    sets,
  });

  const winnerPerspective = generateScoreString({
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
      setScores: isString(scoreStringSide1) ? scoreStringSide1 : '',
    });
  }
  return { score: { ...score, ...stamped, scoreStringSide1, scoreStringSide2 } };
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
  sets: SetScore[];
  matchUpStatus?: MatchUpStatusUnion;
  incoming?: Partial<OvertimeScoreContext>;
}): { sets: SetScore[]; overtime?: OvertimeScoreContext } {
  const layout = parsedFormat && overtimeLayout(parsedFormat as FormatStructure);
  if (!layout) return { sets };

  // setNumber is optional: an unnumbered set is the period its position names
  const phased = sets.map((set, index) => {
    const setNumber = set?.setNumber ?? index + 1;
    const period = scoringPeriod(layout, setNumber);
    return period ? { ...set, setNumber, ...period } : set;
  });
  const context = overtimeScoreContext(parsedFormat as FormatStructure, phased, matchUpStatus ?? '');
  if (!context) return { sets: phased };

  const external = incoming?.decidedIn === 'EXTERNAL' && matchUpStatus === COMPLETED;
  const overtime: OvertimeScoreContext = external
    ? { ...context, decidedIn: 'EXTERNAL', ...(incoming?.decidedBy ? { decidedBy: incoming.decidedBy } : {}) }
    : context;
  return { sets: phased, overtime: { ...overtime, scoreString: overtimeResultString(overtime) } };
}
