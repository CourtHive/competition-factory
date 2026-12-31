import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { canonicalJson } from '@Tools/canonicalJson';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/eventConstants';

/**
 * Shared steps for the rule examples. Every example builds its draw and enters its results through public engine
 * calls. Where a rule describes the state a draw is left in, the example also compares that state with a NEW DRAW in
 * which only the results that still stand were entered: positions, statuses, winners and scores, and for team matches
 * the players and the result of every line.
 *
 * Nothing here asks what a draw is called. Matches are found by structure, round and position, and what follows a
 * match is read from where its winner and loser are sent.
 */

export const drawId = 'rule-example';
export const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
export const played = (winningSide: number, scoreString = '6-1 6-1') =>
  mocks.generateOutcomeFromScoreString({ scoreString, winningSide }).outcome as MatchUpOutcome;

type Params = object;
type Target = HydratedMatchUp | (() => HydratedMatchUp);
const resolved = (target: Target) => (typeof target === 'function' ? target() : target);

/** a new draw of eight unless the profile says otherwise; the same seed gives the same participants and placement */
export function generate(profile: Params = {}, policyDefinitions?: Params) {
  engine.reset();
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, ...structuredClone(profile), drawId } as any],
    policyDefinitions: structuredClone(policyDefinitions),
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  return generated;
}

/** teams of three singles players, with line-ups; two lines win a team match */
export function generateTeams(profile: Params = {}, policyDefinitions?: Params) {
  const line = { matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1, matchUpFormat: FORMAT_STANDARD };
  const tieFormat = {
    collectionDefinitions: [{ collectionId: 'singles', collectionName: 'Singles', ...line }],
    winCriteria: { valueGoal: 2 },
  };
  generate({ eventType: TEAM, tieFormat, ...profile }, policyDefinitions);
  expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
}

/** every match of the draw; the lines of team matches are read from their team match */
export const matches = (): HydratedMatchUp[] =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m: HydratedMatchUp) => !m.collectionId);

/** the match at a round and position of the structure named */
export const at = (structureName: string, roundNumber: number, roundPosition = 1) =>
  defined(
    matches().find(
      (m) => m.structureName === structureName && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    ),
    [structureName, roundNumber, roundPosition].join(' '),
  );
export const byId = (matchUpId?: string) =>
  defined(
    matches().find((m) => m.matchUpId === matchUpId),
    'match ' + matchUpId,
  );

/** where the loser and the winner of a match are sent, as the draw's links say */
export const loserGoesTo = (target: Target) => byId(resolved(target).loserMatchUpId);
export const winnerGoesTo = (target: Target) => byId(resolved(target).winnerMatchUpId);

export const players = (target: Target) => (resolved(target).sides ?? []).map((side) => side.participantId);
export const present = (target: Target) => players(target).filter(Boolean).length;
export const winnerOf = (target: Target) => {
  const matchUp = resolved(target);
  return matchUp.sides?.find((side) => side.sideNumber === matchUp.winningSide)?.participantId;
};
export const loserOf = (target: Target) => {
  const matchUp = resolved(target);
  if (!matchUp.winningSide) return undefined;
  return matchUp.sides?.find((side) => side.sideNumber !== matchUp.winningSide)?.participantId;
};
export const sideOf = (target: Target, participantId?: string) =>
  defined(resolved(target).sides?.find((side) => side.participantId === participantId)?.sideNumber);
/** the lines of a team match */
export const lines = (target: Target) => byId(resolved(target).matchUpId).tieMatchUps ?? [];

/** one call, whatever it answers */
export function attempt(target: Target, outcome: object, params: Params = {}) {
  const { matchUpId } = resolved(target);
  return engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), ...structuredClone(params) });
}

/** one call that must be accepted */
export function enter(target: Target, outcome: object, params: Params = {}) {
  const result = attempt(target, outcome, params);
  expect(result.success, JSON.stringify(result.error ?? result)).toBe(true);
  return result;
}

/** a played win; between two teams, the two lines that decide it */
export function win(target: Target, winningSide: number) {
  const matchUp = resolved(target);
  const decisive = lines(matchUp).slice(0, 2);
  if (!decisive.length) return enter(matchUp, played(winningSide));
  return decisive.map((line) => enter(line, played(winningSide))).pop();
}

/** one call that must be refused and must leave the whole record as it was */
export function refused(target: Target, outcome: object, params: Params = {}) {
  const before = canonicalJson(getTournamentRecords());
  const result = attempt(target, outcome, params);
  expect(result.success).toBeUndefined();
  expect(result.error).toBeDefined();
  expect(canonicalJson(getTournamentRecords())).toEqual(before);
  return result;
}

const result = (m: { matchUpStatus?: string; winningSide?: number; score?: { scoreStringSide1?: string } }) => ({
  status: m.matchUpStatus,
  winner: m.winningSide,
  score: m.score?.scoreStringSide1 || undefined,
});

/** what every match of the draw holds, read by place */
export const standing = () =>
  matches()
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
      // which of two BYEs went on makes no difference: a position that holds a BYE is read as a BYE, not by number
      positions: m.sides?.map((side) => (side.bye ? 'BYE' : side.drawPosition)),
      players: m.sides?.map((side) => side.participantId),
      ...result(m),
      // a team's line-up is read as who plays each line
      lines:
        m.tieMatchUps &&
        m.tieMatchUps
          .map((line) => ({
            line: [line.collectionId, line.collectionPosition].join(' '),
            players: line.sides?.map((side) => side.participantId),
            ...result(line),
          }))
          .sort((a, b) => a.line.localeCompare(b.line)),
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

/**
 * The draw as it stands must equal a new draw. `enterStanding` generates that draw and enters only the results that
 * still stand; what was withdrawn, corrected away or cleared is never entered in it.
 */
export function expectSameAsNewDraw(enterStanding: () => void) {
  const actual = standing();
  enterStanding();
  expect(actual).toStrictEqual(standing());
}
