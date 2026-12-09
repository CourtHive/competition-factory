import { isAggregateFormat } from '@Helpers/matchUpFormatCode/isAggregateFormat';
import { removeFromScore } from './keyValueUtilities';
import { processOutcome } from './processOutcome';
import { ensureInt } from '@Tools/ensureInt';

import { BACKSPACE, OUTCOMEKEYS, SCORE_JOINER, SPACE_KEY } from '@Constants/keyValueConstants';
import type { ScoreEntryState } from './keyValueScore';

export function keyValueTimedSetScore(params: ScoreEntryState & { value: unknown }) {
  let { sets, info, scoreString, winningSide, matchUpStatus } = params;
  const { analysis, lowSide, value } = params;
  let updated, outcomeRemoved;
  if (!sets?.length && value !== BACKSPACE) sets = [{ setNumber: 1 }];
  const setIndex = sets.length - 1;

  if ((OUTCOMEKEYS as readonly unknown[]).includes(value)) {
    ({ sets, info, scoreString, winningSide, matchUpStatus, updated } = handleOutcomeKey({
      sets,
      info,
      scoreString,
      winningSide,
      matchUpStatus,
      analysis,
      lowSide,
      value,
    }));
  } else if (value === BACKSPACE) {
    ({ scoreString, sets, outcomeRemoved } = removeFromScore({
      analysis,
      scoreString,
      sets,
    }));
    ({ sets, scoreString, winningSide, matchUpStatus, updated } = handleBackspace({
      sets,
      scoreString,
      outcomeRemoved,
    }));
  } else if (analysis.hasOutcome) {
    info = 'has outcome';
  } else if (winningSide) {
    return {
      sets,
      scoreString,
      winningSide,
      matchUpStatus,
      updated: false,
      info: 'matchUp is complete',
    };
  } else if (value === SPACE_KEY) {
    ({ sets, scoreString, updated } = handleSpaceKey({ sets, scoreString, winningSide, analysis }));
  } else if (
    value === SCORE_JOINER &&
    sets[setIndex].side1Score !== undefined &&
    sets[setIndex].side2Score === undefined &&
    scoreString &&
    analysis.isNumericEnding
  ) {
    scoreString += '-';
    sets[setIndex].side2Score = 0;
    matchUpStatus = undefined;
    winningSide = undefined;
    updated = true;
  } else if (!Number.isNaN(Number(value))) {
    ({ sets, scoreString, updated } = handleNumericKey({ sets, setIndex, value, scoreString }));
  }

  return { sets, scoreString, winningSide, matchUpStatus, info, updated };
}

function handleOutcomeKey({
  sets,
  info,
  scoreString,
  winningSide,
  matchUpStatus,
  analysis,
  lowSide,
  value,
}: ScoreEntryState & { value: unknown }) {
  let updated;
  const lastSet = sets.at(-1) ?? {};
  const { side1Score, side2Score } = lastSet;
  // a score of zero is a score: only an absent side 2 score is missing
  if (side1Score !== undefined && side2Score === undefined) {
    info = 'missing side2Score';
  } else if (analysis.finalSetIsComplete || winningSide) {
    info = 'final set is already complete';
  } else if (analysis.isIncompleteSetScore) {
    info = 'incomplete set scoreString';
  } else {
    ({ sets, scoreString, winningSide, matchUpStatus, updated } = processOutcome({
      lowSide,
      value,
      sets,
      scoreString,
      matchUpStatus,
      winningSide,
    }));
  }
  return { sets, info, scoreString, winningSide, matchUpStatus, updated };
}

function handleBackspace({
  sets,
  scoreString,
  outcomeRemoved,
}: Pick<ScoreEntryState, 'sets' | 'scoreString'> & { outcomeRemoved?: boolean }) {
  let updatedScoreString = scoreString;
  let updatedSets = sets;

  if (updatedScoreString?.trim() === '') {
    updatedScoreString = updatedScoreString.trim();
  }
  if (!updatedScoreString) updatedSets = [];

  if (outcomeRemoved) {
    const lastSet = updatedSets.at(-1) ?? {};
    const { side1Score, side2Score } = lastSet;
    // a score of zero is a score: the set winner is restored whenever both scores are present
    if (side1Score !== undefined && side2Score !== undefined) {
      const setWinner = (side1Score > side2Score && 1) || (side2Score > side1Score && 2) || undefined;
      if (setWinner) {
        lastSet.winningSide = setWinner;
        updatedSets.push({ setNumber: updatedSets.length + 1 });
      }
    }
  }

  return {
    sets: updatedSets,
    scoreString: updatedScoreString,
    winningSide: undefined,
    matchUpStatus: undefined,
    updated: true,
  };
}

function handleSpaceKey({
  sets,
  scoreString,
  winningSide,
  analysis,
}: Pick<ScoreEntryState, 'sets' | 'scoreString' | 'winningSide' | 'analysis'>) {
  let updated;
  let updatedScoreString = scoreString;
  const lastSet = sets.at(-1) ?? {};
  const { side1Score, side2Score } = lastSet;
  const bothScored = side1Score !== undefined && side2Score !== undefined;
  const setWinningSide =
    (bothScored && side1Score > side2Score && 1) || (bothScored && side2Score > side1Score && 2) || undefined;

  // an aggregate format's period may end level, even 0-0: it closes on both scores, and counts toward the total
  const format = analysis.matchUpScoringFormat;
  const aggregate = isAggregateFormat(format);
  const levelClose = aggregate && side1Score !== undefined && side2Score !== undefined;

  if ((setWinningSide || levelClose) && !winningSide && !analysis.isIncompleteSetScore) {
    // the branch is reached only with a scored last set, which lastSet is
    const closed = lastSet;
    if (setWinningSide) closed.winningSide = setWinningSide;
    if (aggregate) closed.segmentComplete = true;
    // the N periods are all there are: a level total's decider is entered in the dialog, not keyed
    if (!(aggregate && format?.exactly && sets.length >= format.exactly)) sets.push({ setNumber: sets.length + 1 });
    updatedScoreString += ' ';
    updated = true;
  }

  return { sets, scoreString: updatedScoreString, updated };
}

function handleNumericKey({
  sets,
  setIndex,
  value,
  scoreString,
}: Pick<ScoreEntryState, 'sets' | 'scoreString'> & { setIndex: number; value: unknown }) {
  let currentSetScore;
  let updated;
  let updatedScoreString = scoreString;

  if (sets[setIndex].side2Score === undefined) {
    const newValue = ensureInt((sets[setIndex].side1Score || 0).toString() + value)
      .toString()
      .slice(0, 2);
    sets[setIndex].side1Score = ensureInt(newValue);
    currentSetScore = sets[setIndex].side1Score.toString();
    updated = true;
  } else {
    const newValue = ensureInt((sets[setIndex].side2Score || 0).toString() + value)
      .toString()
      .slice(0, 2);
    sets[setIndex].side2Score = ensureInt(newValue);
    currentSetScore = [sets[setIndex].side1Score, sets[setIndex].side2Score].join('-');
    updated = true;
  }

  if (updated) {
    const priorSetScores = (sets.slice(0, setIndex) ?? [])
      .filter((set) => set)
      .map((set) => [set.side1Score, set.side2Score].join('-'))
      .join(' ');
    updatedScoreString = priorSetScores ? priorSetScores + ' ' + currentSetScore : currentSetScore;
  }

  return { sets, scoreString: updatedScoreString, updated };
}
