import {
  at,
  attempt,
  clear,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  matches,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, expect, it, vi } from 'vitest';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { CANCELLED, COMPLETED, DEFAULTED, NOT_PLAYED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { AD_HOC, FIRST_MATCH_LOSER_CONSOLATION, SWISS } from '@Constants/drawDefinitionConstants';
import { INVALID_MATCHUP_STATUS, MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { DOUBLES, TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function start(won: boolean, named = false) {
  setClock('2026-10-25T00:01:00.000Z');
  const profile = { eventType: TEAM, drawSize: 4, tieFormat: threeSingles };
  if (named) generateTeams(profile);
  else generate(profile);
  const dual = at('Main', 1);
  if (won) enter(dual, { matchUpStatus: COMPLETED, winningSide: 1 }, { disableAutoCalc: true });
  else expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const [line] = lines(dual);
  return { dual, line };
}

const award = { matchUpStatus: WALKOVER, winningSide: 1 };
const retirement = { matchUpStatus: RETIRED, winningSide: 1 };
const points = {
  score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }], scoreStringSide1: '3-1', scoreStringSide2: '1-3' },
};
const enable = { enableAutoCalc: true };

it.each([
  { won: false, outcome: retirement, flags: {} },
  { won: false, outcome: { ...award, ...points }, flags: { disableAutoCalc: true } },
  { won: false, outcome: award, flags: enable },
  { won: false, outcome: { matchUpStatus: NOT_PLAYED, ...points }, flags: {} },
  { won: true, outcome: { matchUpStatus: CANCELLED }, flags: enable },
  { won: true, outcome: clear, flags: {} },
  { won: true, outcome: clear, flags: enable },
])('refuses an unnamed manual line without a copy ($outcome.matchUpStatus, $flags)', ({ won, outcome, flags }) => {
  const { line } = start(won);
  const standings = standing();
  const before = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, notice])) });
  expect(attempt(line, outcome, flags)).toStrictEqual({
    error: MISSING_ASSIGNMENTS,
    stack: ['attemptToModifyScore', 'noDownStreamDependencies', 'setMatchUpStatus', 'setMatchUpStatus'],
  });
  expect(notice).not.toHaveBeenCalled();
  expect(storedRecord()).toStrictEqual(before);
  expect(standing()).toStrictEqual(standings);
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
});

it.each([
  { drawType: SWISS, matchUpStatus: WALKOVER },
  { drawType: AD_HOC, matchUpStatus: DEFAULTED },
])('keeps the status refusal ahead of the assignment check in $drawType', ({ drawType, matchUpStatus }) => {
  generate({ eventType: TEAM, drawType, drawSize: 4, roundsCount: 1, automated: true, tieFormat: threeSingles });
  const dual = matches()[0];
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const before = structuredClone(storedRecord());
  expect(attempt(lines(dual)[0], { matchUpStatus, winningSide: 1 }, enable)).toStrictEqual({
    error: INVALID_MATCHUP_STATUS,
    info: 'matchUpStatus requires assigned participants',
    context: { matchUpStatus, requiredParticipants: false },
    stack: ['setMatchUpStatus'],
  });
  expect(storedRecord()).toStrictEqual(before);
});

it('keeps an unplayed award available without names and lets the caller clear it', () => {
  const { dual, line } = start(false);
  enter(line, award);
  enter(line, clear);
  expect(stored(winnerGoesTo(dual).matchUpId).drawPositions).toStrictEqual([]);
});

it.each(['assigned', 'optional'])('allows a retirement when the players are %s', (kind) => {
  const { dual, line } = start(false, kind === 'assigned');
  if (kind === 'optional')
    expect(
      engine.attachPolicies({
        policyDefinitions: { scoring: { requireParticipantsForScoring: false } },
        allowReplacement: true,
      }).success,
    ).toBe(true);
  enter(line, retirement);
  expect(stored(winnerGoesTo(dual).matchUpId).drawPositions).toStrictEqual([]);
});

// A line on a manual dual waiting for a team has its own status and winner checks.
const singles = { ...threeSingles.collectionDefinitions[0], matchUpCount: 2 };
const doubles = {
  ...singles,
  collectionId: 'doubles',
  collectionName: 'Doubles',
  matchUpType: DOUBLES,
  matchUpCount: 1,
};
const mixedLines = { ...threeSingles, collectionDefinitions: [singles, doubles] };

function expectUntouched(
  dual: ReturnType<typeof at>,
  line: ReturnType<typeof lines>[number],
  outcome: object,
  flags: object,
  reply: object,
) {
  expect(dual.sides?.filter((side) => side.participantId)).toHaveLength(1);
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const previous = standing();
  const before = structuredClone(storedRecord());
  const original = structuredClone(stored(line.matchUpId));
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, notice])) });
  const result = attempt(line, outcome, flags);
  expect(notice).not.toHaveBeenCalled();
  expect(stored(line.matchUpId)).toStrictEqual(original);
  expect(storedRecord()).toStrictEqual(before);
  expect(standing()).toStrictEqual(previous);
  expect(result).toStrictEqual(reply);
}

it.each([
  { outcome: award, flags: {} },
  { outcome: { matchUpStatus: DEFAULTED, winningSide: 2 }, flags: enable },
  { outcome: { ...award, ...points }, flags: { disableAutoCalc: true } },
])(
  'keeps an unassigned singles line untouched after one team advances past a bye ($outcome.matchUpStatus, $flags)',
  ({ outcome, flags }) => {
    generate({ drawSize: 8, participantsCount: 5, eventType: TEAM, tieFormat: mixedLines });
    const dual = at('Main', 2, 2);
    expectUntouched(dual, lines(dual)[0], outcome, flags, {
      error: INVALID_MATCHUP_STATUS,
      info: 'matchUpStatus requires assigned participants',
      context: { matchUpStatus: outcome.matchUpStatus, requiredParticipants: false },
      stack: ['setMatchUpStatus'],
    });
  },
);

it('names the vacant team side when its doubles line is awarded in consolation', () => {
  generate({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, eventType: TEAM, tieFormat: mixedLines });
  enter(at('Main', 1, 2), played(1), { disableAutoCalc: true });
  const dual = at('Consolation', 1);
  const line = lines(dual).find((entry) => entry.collectionId === 'doubles')!;
  expectUntouched(
    dual,
    line,
    award,
    {},
    {
      error: MISSING_ASSIGNMENTS,
      info: 'a TEAM line is won by a team: its winningSide names a side of the dual holding none',
      context: { winningSide: 1 },
      stack: ['setMatchUpStatus', 'setMatchUpStatus'],
    },
  );
});
