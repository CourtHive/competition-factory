// constants and types
import type { AccountEvent, AccountPlace, GroupStanding, OutcomeAccount, ResultState } from './outcomeAccountTypes';
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import type { Tournament } from '@Types/tournamentTypes';
import {
  ABANDONED,
  AWAITING_RESULT,
  CANCELLED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  IN_PROGRESS,
  NOT_PLAYED,
  RETIRED,
  SUSPENDED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

type DescribeArgs = {
  /** name participants from the record; without it they are called Participant A, B, … in order of appearance */
  withNames?: boolean;
  tournamentRecord?: Tournament;
  outcomeAccount: OutcomeAccount;
  /** also say where a team's own line-up was stored or taken away beside it, which a director rarely needs */
  detail?: boolean;
};
export type OutcomeStatement = { eventId: number; text: string };
type DescribeResult = { statements?: OutcomeStatement[]; text?: string; error?: ErrorType };

const STATUS_PHRASE: Record<string, string> = {
  [DOUBLE_WALKOVER]: 'a double walkover',
  [DOUBLE_DEFAULT]: 'a double default',
  [AWAITING_RESULT]: 'awaiting a result',
  [IN_PROGRESS]: 'in progress',
  [DEAD_RUBBER]: 'a dead rubber',
  [NOT_PLAYED]: 'not played',
  [INCOMPLETE]: 'incomplete',
  [SUSPENDED]: 'suspended',
  [ABANDONED]: 'abandoned',
  [CANCELLED]: 'cancelled',
  [WALKOVER]: 'a walkover',
  [DEFAULTED]: 'a default',
  [RETIRED]: 'a retirement',
};
const METHOD: Record<string, string> = {
  [WALKOVER]: ' by walkover',
  [DEFAULTED]: ' by default',
  [RETIRED]: ' by retirement',
};

function winMethod(result: ResultState) {
  return (result.matchUpStatus && METHOD[result.matchUpStatus]) ?? '';
}

function decisionText(result: ResultState, who: Who, winnerId: string, loserId?: string) {
  const how = winMethod(result);
  const score = scoreOf(result) ? ', ' + scoreOf(result) : '';
  if (!loserId) return `${who(winnerId)} wins${how}${score}`;
  const verb = how ? `won${how} over` : 'defeated';
  return `${who(winnerId)} ${verb} ${who(loserId)}${score}`;
}

// Some policies allow scoring before assignment. State who holds the
// decision without claiming a player won or judging the policy.
function unnamedSide(result: ResultState, past = false) {
  const qualifier = result.winnerIsQualifier ? ', reserved for a qualifier,' : '';
  const verb = past ? 'was' : 'is';
  const vacant = result.winnerIsQualifier ? '' : `, but no participant ${verb} assigned to that side`;
  const score = scoreOf(result) ? ', ' + scoreOf(result) : '';
  return `side ${result.winningSide}${qualifier} ${verb} recorded as the winner${winMethod(result)}${score}${vacant}`;
}

/**
 * Turn an account into statements a tournament director can read. The same account always gives the same words; the
 * account is the record of what happened, and this is one way of saying it.
 */
export function describeOutcome(params: DescribeArgs): DescribeResult {
  const { outcomeAccount, tournamentRecord, withNames, detail } = params;
  if (!Array.isArray(outcomeAccount?.events)) return { error: INVALID_VALUES };

  const names = new Map<string, string>();
  if (withNames) {
    for (const participant of tournamentRecord?.participants ?? []) {
      if (participant.participantName) names.set(participant.participantId, participant.participantName);
    }
  }
  const aliases = new Map<string, string>();
  const who = (participantId?: string) => {
    if (!participantId) return 'no participant';
    const named = names.get(participantId);
    if (named) return named;
    if (!aliases.has(participantId)) aliases.set(participantId, 'Participant ' + letters(aliases.size));
    return aliases.get(participantId) as string;
  };

  const told = outcomeAccount.events.filter((event) => detail || !routine(event));
  const statements = told.map((event) => ({ eventId: event.id, text: sentence(event, who) }));
  return { statements, text: statements.map(({ text }) => text).join(' ') };
}

/** a team's own line-up stored beside it, or taken away with it: the record's housekeeping, not news */
function routine(event: AccountEvent): boolean {
  // a line-up changed for no reason the account can give is an edit, and an edit is always said
  if (event.cause.kind !== 'event') return false;
  if (event.type === 'lineUpPlaced') return !!event.lineUpTeamId && event.lineUpTeamId === event.seatedTeamId;
  return event.type === 'lineUpRemoved' && !event.seatedTeamId;
}

// A, B, … Z, AA, AB, …
function letters(index: number): string {
  let label = '';
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) label = String.fromCodePoint(65 + (n % 26)) + label;
  return label;
}

function where(place: AccountPlace): string {
  const round = place.roundName ?? (place.roundNumber ? 'round ' + place.roundNumber : undefined);
  const match = place.roundPosition ? 'match ' + place.roundPosition : undefined;
  const line = place.dualMatchUpId
    ? [place.collectionName ?? 'line', place.collectionPosition].filter(Boolean).join(' ')
    : undefined;
  return [place.structureName, round, match, line].filter(Boolean).join(', ') || 'the matchUp';
}

/** the score as the winner reads it; with no winner, as side 1 reads it */
const scoreOf = (result: ResultState) =>
  result.winningSide === 2 ? (result.scoreSide2 ?? result.score) : result.score;

function resultText(result: ResultState): string {
  const status = result.matchUpStatus ? STATUS_PHRASE[result.matchUpStatus] : undefined;
  const score = scoreOf(result);
  if (status && score) return status + ' at ' + score;
  if (status) return status;
  if (score) return score;
  return result.winningSide ? 'a win for side ' + result.winningSide : 'no result';
}

function standingText(standing: GroupStanding[], who: (participantId?: string) => string): string {
  return standing.map(({ participantId, order }) => order + '. ' + who(participantId)).join(', ');
}

type Who = (participantId?: string) => string;

function sentence(event: AccountEvent, who: Who): string {
  const follows = event.cause.kind === 'event' ? event.cause.rule : undefined;
  switch (event.type) {
    case 'resultEntered':
      return enteredText(event, who, follows);
    case 'scoreUpdated': {
      const score = scoreOf(event.result);
      const status = event.result.matchUpStatus ? STATUS_PHRASE[event.result.matchUpStatus] : undefined;
      if (!score) return `${capital(where(event.place))} is now ${status ?? 'under way'}.`;
      return `${capital(where(event.place))} now stands at ${score}${status && status !== 'in progress' ? ' (' + status + ')' : ''}.`;
    }
    case 'resultCleared': {
      const lead = follows === 'exit' ? 'As a result, the result of ' : 'The result of ';
      return lead + where(event.place) + ' was removed (it was ' + resultText(event.previous) + ').';
    }
    case 'resultChanged':
      return changedText(event, who, follows);
    case 'participantPlaced':
      return placedText(event, who, follows);
    case 'participantRemoved':
      return `${who(event.participantId)} was withdrawn from ${where(event.place)}, side ${event.sideNumber}.`;
    case 'participantMovedSide':
      return `${who(event.participantId)} is now on side ${event.sideNumber} of ${where(event.place)} (was side ${event.fromSideNumber}).`;
    case 'byePlaced': {
      const placedAt = `a BYE was placed in ${where(event.place)}, side ${event.sideNumber}.`;
      if (follows === 'exit' && event.from && event.link) {
        return `With no ${event.link} to come from ${where(event.from)}, ${placedAt}`;
      }
      return follows === 'bye' ? 'With only a BYE to come, ' + placedAt : capital(placedAt);
    }
    case 'byeRemoved':
      return `The BYE in ${where(event.place)}, side ${event.sideNumber}, was removed.`;
    case 'lineUpPlaced':
      return lineUpText(event, who);
    case 'lineUpRemoved': {
      const whose = event.lineUpTeamId ? who(event.lineUpTeamId) + "'s line-up" : 'The line-up';
      return `${whose} was removed from side ${event.sideNumber} of ${where(event.place)}.`;
    }
    case 'lineUpLeftBehind':
      return leftBehindText(event, who);
    case 'lineUpRearranged': {
      const whose = event.lineUpTeamId ? who(event.lineUpTeamId) + "'s line-up" : 'The line-up';
      return `${whose} on side ${event.sideNumber} of ${where(event.place)} was rearranged.`;
    }
    case 'groupCompleted':
      return `${event.structureName ?? 'The group'} is complete. Final order: ${standingText(event.standing, who)}.`;
    case 'groupReopened':
      return `${event.structureName ?? 'The group'} is no longer complete.`;
    case 'groupOrderChanged':
      return `The final order of ${event.structureName ?? 'the group'} changed: ${standingText(event.standing, who)}.`;
    default:
      return 'Nothing changed.';
  }
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function enteredText(event: Extract<AccountEvent, { type: 'resultEntered' }>, who: Who, follows?: string): string {
  const { result, place, winnerId, loserId } = event;
  const at = where(place);
  let lead = capital(at) + ': ';
  if (follows === 'line') lead = 'That decided ' + at + ': ';
  if (follows === 'exit') lead = 'As a result, in ' + at + ', ';
  if (result.winningSide && winnerId && !loserId) {
    // an opponent who never arrived: the other matchUp produced nobody
    const how = (result.matchUpStatus && STATUS_PHRASE[result.matchUpStatus]) ?? 'the win';
    const text = `${who(winnerId)} receives ${how} in ${at}, with no opponent to come.`;
    return follows === 'exit' ? 'As a result, ' + text : text;
  }
  if (result.winningSide) {
    const outcome = winnerId ? decisionText(result, who, winnerId, loserId) : unnamedSide(result);
    return `${lead}${outcome}.`;
  }
  const waiting = result.matchUpStatus === WALKOVER || result.matchUpStatus === DEFAULTED;
  const suffix = waiting ? ', with no winner until an opponent arrives' : '';
  const text = `${lead}the matchUp is now ${resultText(result)}${suffix}.`;
  return follows ? text : capital(text);
}

function changedText(event: Extract<AccountEvent, { type: 'resultChanged' }>, who: Who, follows?: string): string {
  const { result, previous, place, winnerId, loserId, previousWinnerId } = event;
  const lead = follows === 'exit' ? 'As a result, the result of ' : 'The result of ';
  // participants are lettered as they are first mentioned, so the new result is worded before the old one
  let now = `is now ${resultText(result)}`;
  if (result.winningSide) {
    now = 'was changed: ' + (winnerId ? decisionText(result, who, winnerId, loserId) : unnamedSide(result));
  } else if (previous.winningSide && (result.matchUpStatus === WALKOVER || result.matchUpStatus === DEFAULTED)) {
    now += ' with no winner';
  }
  let was = `it was ${resultText(previous)}`;
  if (previous.winningSide) {
    const score = scoreOf(previous) ? ', ' + scoreOf(previous) : '';
    was = previousWinnerId
      ? `${who(previousWinnerId)} had won${winMethod(previous)}${score}`
      : unnamedSide(previous, true);
  }
  return `${lead}${where(place)} ${now} (before, ${was}).`;
}

function placedText(event: Extract<AccountEvent, { type: 'participantPlaced' }>, who: Who, follows?: string): string {
  const participant = who(event.participantId);
  const to = `${where(event.place)}, side ${event.sideNumber}`;
  if (follows === 'bye') return `${participant} goes on through the BYE to ${to}.`;
  if (event.link === 'winner') return `${participant} advances to ${to}.`;
  if (event.link === 'loser') {
    const from = event.from ? ' as the loser of ' + where(event.from) : '';
    return `${participant} moves to ${to}${from}.`;
  }
  return `${participant} was placed in ${to}.`;
}

function lineUpText(event: Extract<AccountEvent, { type: 'lineUpPlaced' }>, who: Who): string {
  const count = event.participantIds.length;
  const players = count === 1 ? '1 player' : count + ' players';
  const side = `side ${event.sideNumber} of ${where(event.place)}`;
  if (event.lineUpTeamId && event.lineUpTeamId === event.seatedTeamId) {
    return `${who(event.lineUpTeamId)}'s line-up (${players}) is set on ${side}.`;
  }
  const whose = event.lineUpTeamId ? `${who(event.lineUpTeamId)}'s line-up (${players})` : `A line-up of ${players}`;
  const seated = event.seatedTeamId ? `where ${who(event.seatedTeamId)} is seated` : 'where no team is seated';
  return `${whose} stands on ${side}, ${seated}.`;
}

function leftBehindText(event: Extract<AccountEvent, { type: 'lineUpLeftBehind' }>, who: Who): string {
  const count = event.participantIds.length;
  const players = count === 1 ? '1 player' : count + ' players';
  const whose = event.lineUpTeamId ? `${who(event.lineUpTeamId)}'s line-up (${players})` : `A line-up of ${players}`;
  const seated = event.seatedTeamId ? `where ${who(event.seatedTeamId)} is now seated` : 'where no team is seated';
  return `${whose} is still on side ${event.sideNumber} of ${where(event.place)}, ${seated}.`;
}
