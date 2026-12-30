import { resolveTieScoreSource } from '@Query/hierarchical/tieFormats/resolveTieScoreSource';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { canonicalJson } from '@Tools/canonicalJson';
import engine from '@Engines/syncEngine';
import { afterAll } from 'vitest';
import fs from 'node:fs';

// constants and types
import { CLEAR_SCORE, EXIT, SCHEDULE, SCHEDULE_DATE, SCORE, STATUS } from '@Constants/matchUpActionConstants';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * WHAT THE PRODUCT OFFERS, asked before a random history takes a step.
 *
 * A user interface builds its controls from `matchUpActions` and `positionActions`, so a history a director could
 * have made holds only calls those two queries offered at the time. A generator proposes a call, `offeredResult` or
 * `offeredPositionChange` asks whether it is among the valid actions, and the call that goes out is built from the
 * method and payload the action returned. A proposal that is not offered is counted by kind and left out of the
 * history; the same proposals, sent directly, are judged by `directCall` alone: refused with nothing changed and
 * nothing announced, or accepted with the draw still consistent.
 */

type Counts = Record<string, number>;
const tally: { offered: Counts; dropped: Counts; direct: Counts } = { offered: {}, dropped: {}, direct: {} };
const bump = (counts: Counts, key: string) => (counts[key] = (counts[key] ?? 0) + 1);

/** OFFERED_ACTIONS_TALLY=<file>: one line per test file with what its histories were offered, dropped and sent */
export function reportOfferedActions(file: string) {
  afterAll(() => {
    const out = process.env.OFFERED_ACTIONS_TALLY;
    if (out) fs.appendFileSync(out, JSON.stringify({ file: file.split('/src/tests/')[1] ?? file, ...tally }) + '\n');
  });
}

const record = () => Object.values(getTournamentRecords())[0] as Tournament;

export type ResultRequest = {
  outcome: MatchUpOutcome & { matchUpStatus?: string };
  matchUpId: string;
  drawId: string;
  [flag: string]: unknown;
};
type Action = {
  payload?: Record<string, any>;
  disabledMatchUpStatuses?: string[];
  availableParticipantIds?: string[];
  availableAssignments?: { drawPosition: number }[];
  method?: string;
  type: string;
};
export type OfferedCall = { method: string; params: Record<string, any>; kind: string; complete: boolean };

const doubleExit = (status?: string) => status === DOUBLE_WALKOVER || status === DOUBLE_DEFAULT;
const singleExit = (status?: string) => status === WALKOVER || status === DEFAULTED;

/** what a result request asks for, in the words the counts are kept in */
export function resultKind({ matchUpStatus, winningSide }: ResultRequest['outcome']): string {
  if (matchUpStatus === TO_BE_PLAYED && !winningSide) return 'clear';
  if (doubleExit(matchUpStatus)) return 'double exit';
  if (matchUpStatus === WALKOVER) return 'walkover';
  if (matchUpStatus === DEFAULTED) return 'default';
  if (matchUpStatus === RETIRED) return 'retirement';
  if (!matchUpStatus || matchUpStatus === COMPLETED) return 'win';
  return 'status alone';
}

function matchUpOffer({ drawId, matchUpId }: { drawId: string; matchUpId: string }) {
  const answer = engine.matchUpActions({ drawId, matchUpId });
  const actions: Action[] = answer.validActions ?? [];
  const of = (type: string) => actions.find((action) => action.type === type);
  const withheld = (type: string) => !!answer.withheldActions?.some((action: Action) => action.type === type);
  return { of, withheld, isByeMatchUp: !!answer.isByeMatchUp };
}

const NO_TEAM_FORM = 'a team match scored from its lines is offered no result form';

/**
 * A team match scored from its lines takes its winner and its score from them: a winner named on it by hand, a score
 * of sets and games, or automatic scoring switched on beside a named result is no form's request. `fromLines` says
 * the match stands scored from its lines, where no SCORE action is offered at all.
 */
function teamRequestNotMade(request: ResultRequest): { reason?: string; fromLines?: boolean } {
  // read from the stored record: the question is asked before every step, and an engine query would copy the event
  const event = record().events?.find((each) => each.drawDefinitions?.some((draw) => draw.drawId === request.drawId));
  const drawDefinition = event?.drawDefinitions?.find((draw) => draw.drawId === request.drawId);
  if (!drawDefinition) return {};
  const { matchUp, structure } = findDrawMatchUp({ drawDefinition, matchUpId: request.matchUpId, inContext: false });
  if (!matchUp?.tieMatchUps) return {};
  const { matchUpStatus, winningSide, score } = request.outcome;
  if (score?.sets?.length) return { reason: 'sets and games on a team match' };
  const named = !!winningSide || (!!matchUpStatus && matchUpStatus !== TO_BE_PLAYED);
  if (request.enableAutoCalc && named) return { reason: 'automatic scoring switched on beside a named result' };
  const stands =
    firstClassOrExtension({ element: matchUp, attribute: 'disableAutoCalc', name: DISABLE_AUTO_CALC }) ||
    resolveTieScoreSource({ drawDefinition, event, structure, matchUp }) === 'REPORTED';
  if (!stands && !request.disableAutoCalc && winningSide && (!matchUpStatus || matchUpStatus === COMPLETED))
    return { reason: 'a team winner named by hand' };
  return { fromLines: !stands };
}

/**
 * The call a result request becomes when the matchUp's valid actions hold it, or the reason it is not offered.
 * `complete` says the action came with its whole outcome (a clear, an exit before the opponent arrives): taken as
 * offered it must succeed. A SCORE or STATUS action offers a form, and the form's entry may still be refused.
 */
export function offeredResult(request: ResultRequest): { call?: OfferedCall; kind: string; reason?: string } {
  const { drawId, matchUpId, outcome, ...flags } = request;
  const kind = resultKind(outcome);
  const team = teamRequestNotMade(request);
  if (team.reason) return { kind, reason: team.reason };
  const { of, withheld, isByeMatchUp } = matchUpOffer({ drawId, matchUpId });
  const built = (action: Action, complete: boolean, given?: object): OfferedCall => ({
    params: { ...flags, drawId: action.payload?.drawId, matchUpId: action.payload?.matchUpId, outcome: given },
    method: action.method ?? 'setMatchUpStatus',
    complete,
    kind,
  });
  if (kind === 'clear') {
    const clear = of(CLEAR_SCORE);
    if (clear) return { kind, call: built(clear, true, clear.payload?.outcome) };
    if (isByeMatchUp) return { kind, reason: 'a BYE match' };
    return { kind, reason: withheld(CLEAR_SCORE) ? 'the clear is withheld' : 'no result to clear, or not its own' };
  }
  const score = of(SCORE);
  const status = outcome.matchUpStatus;
  if (score && !(status && score.disabledMatchUpStatuses?.includes(status)))
    return { kind, call: built(score, false, outcome) };
  if (score) return { kind, reason: 'the status is disabled for this match' };
  const alone = kind === 'status alone' && of(STATUS);
  if (alone) return { kind, call: built({ ...alone, payload: { drawId, matchUpId } }, false, outcome) };
  const exit = singleExit(status) && of(EXIT);
  if (exit && exit.payload?.outcome?.winningSide === outcome.winningSide)
    return { kind, call: built(exit, true, { ...exit.payload?.outcome, matchUpStatus: status }) };
  if (exit) return { kind, reason: 'the exit offered awards the other side' };
  if (isByeMatchUp) return { kind, reason: 'a BYE match' };
  if (team.fromLines) return { kind, reason: NO_TEAM_FORM };
  return { kind, reason: 'not ready to score, or decided by the draw' };
}

/** counts the proposal, and returns its call when the product offers it */
export function takeOfferedResult(request: ResultRequest): OfferedCall | undefined {
  const { call, kind, reason } = offeredResult(request);
  if (call) bump(tally.offered, `result: ${kind}`);
  else bump(tally.dropped, `result: ${kind}; ${reason}`);
  return call;
}

/** counts a proposal its generator left out before asking: the request could not be put together */
export function leaveOut(request: ResultRequest, reason: string) {
  bump(tally.dropped, `result: ${resultKind(request.outcome)}; ${reason}`);
}

/** the schedule action of a matchUp, when it is offered one: a BYE matchUp is not */
export function offeredSchedule(target: { drawId: string; matchUpId: string }) {
  const { of } = matchUpOffer(target);
  // a decided matchUp is still offered its date and time
  const action = of(SCHEDULE) ?? of(SCHEDULE_DATE);
  if (action) bump(tally.offered, 'schedule');
  else bump(tally.dropped, 'schedule; a BYE match');
  return action && { method: action.method ?? 'addMatchUpScheduleItems', payload: action.payload ?? target };
}

const POSITION_CHANGES = ['BYE', 'REMOVE', 'SWAP', 'ASSIGN'];

/**
 * One of the changes offered at a draw position, chosen at random: a BYE placed, the assignment removed, a swap with
 * one of the positions the action lists, or one of the participants it lists placed on an empty position.
 */
export function takeOfferedPositionChange(
  random: () => number,
  place: { drawId: string; structureId: string; drawPosition: number },
): OfferedCall | undefined {
  const answer = engine.positionActions(place);
  const actions: Action[] = (answer.validActions ?? []).filter(
    (action: Action) => POSITION_CHANGES.includes(action.type) && action.method,
  );
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const usable = actions.filter(
    (action) =>
      (action.type !== 'SWAP' || action.availableAssignments?.length) &&
      (action.type !== 'ASSIGN' || action.availableParticipantIds?.length),
  );
  if (!usable.length) {
    bump(tally.dropped, 'position change; none offered at the position');
    return undefined;
  }
  const action = pick(usable);
  const params: Record<string, any> = { ...action.payload };
  if (action.type === 'SWAP')
    params.drawPositions = [place.drawPosition, pick(action.availableAssignments ?? []).drawPosition];
  if (action.type === 'ASSIGN') params.participantId = pick(action.availableParticipantIds ?? []);
  const kind = `position: ${action.type}`;
  bump(tally.offered, kind);
  return { method: action.method as string, params, kind, complete: true };
}

export const send = ({ method, params }: { method: string; params: Record<string, any> }) =>
  (engine as unknown as Record<string, (params: object) => { error?: { code?: string }; success?: boolean }>)[method](
    structuredClone(params),
  );

/**
 * An offered call is sent. Returns what went wrong, if anything: a refusal that changed the record, a refusal of an
 * action that came complete, or a draw left inconsistent.
 */
export function sendOffered(call: OfferedCall, { invariants = true } = {}): string | undefined {
  const before = canonicalJson(record());
  const { error } = send(call);
  if (error && canonicalJson(record()) !== before) return `refused ${error.code} with the record changed`;
  if (error && call.complete) return `offered and refused: ${error.code}`;
  if (error || !invariants) return undefined;
  const violations = drawInvariants(record());
  return violations.length ? `left the draw inconsistent: ${JSON.stringify(violations).slice(0, 400)}` : undefined;
}

const TOPICS = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, UPDATE_INCONTEXT_MATCHUP];

/**
 * A call sent whether or not it is offered; `kind` is given, and counted, when it is not. Its only judgement: refused
 * with the record unchanged and nothing announced, or accepted with the draw's invariants still holding.
 */
export function directCall(
  kind: string | undefined,
  call: { method: string; params: Record<string, any> },
): string | undefined {
  if (kind) bump(tally.direct, kind);
  const before = canonicalJson(record());
  const notices: string[] = [];
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
  let error: { code?: string } | undefined;
  try {
    error = send(call).error;
  } finally {
    setSubscriptions({ subscriptions: {} });
  }
  if (error) {
    if (canonicalJson(record()) !== before) return `refused ${error.code} with the record changed`;
    return notices.length ? `refused ${error.code} after announcing ${[...new Set(notices)].join(', ')}` : undefined;
  }
  const violations = drawInvariants(record());
  return violations.length ? `left the draw inconsistent: ${JSON.stringify(violations).slice(0, 400)}` : undefined;
}

/** a result sent as proposed: counted as direct when its matchUp does not offer it, and judged as `directCall` does */
export function directResult(request: ResultRequest, log?: ReturnType<typeof history>, where = '') {
  const { call, kind, reason } = offeredResult(request);
  const direct = { method: 'setMatchUpStatus', params: request };
  log?.add(direct, `${where}${call ? '' : ' (not offered)'}`);
  return directCall(call ? undefined : `result: ${kind}; ${reason}`, direct);
}

/**
 * The calls of one history, kept so a finding can be reported with them. OFFERED_ACTIONS_FINDINGS=<file> writes each
 * finding there and lets the run go on to its next seed; without it a finding fails the test.
 */
export function history(label: string) {
  const calls: string[] = [];
  const sent: object[] = [];
  return {
    add: (call: { method: string; params: Record<string, any> }, where = '') => {
      const { drawId: _d, policyDefinitions: _p, matchUpId: _m, structureId: _s, ...rest } = call.params;
      calls.push(`${call.method} ${where} ${JSON.stringify(rest)}`);
      sent.push({ method: call.method, params: call.params });
    },
    /** true when the finding was written and the history should stop */
    finding(detail: string | undefined): boolean {
      if (!detail) return false;
      const out = process.env.OFFERED_ACTIONS_FINDINGS;
      if (!out) throw new Error(`${label}: ${detail}\n${calls.join('\n')}`);
      fs.appendFileSync(out, JSON.stringify({ label, detail, calls, sent }) + '\n');
      return true;
    },
  };
}
