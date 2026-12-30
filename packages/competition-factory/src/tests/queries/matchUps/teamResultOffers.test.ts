import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as legacy from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import {
  ABANDONED,
  COMPLETED,
  BYE,
  CANCELLED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  DEFAULTED,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  AD_HOC,
  SINGLE_ELIMINATION,
  ROUND_ROBIN,
  MAIN,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { SINGLES, TEAM, DOUBLES } from '@Constants/eventConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_MATCHUP_ACTIONS, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SCHEDULE, SCORE, STATUS, EXIT, SCORE_METHOD } from '@Constants/matchUpActionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

const drawId = 'result-offers';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
function start({
  eventType = TEAM,
  requirePlayers = true,
  attach = true,
  drawType = SINGLE_ELIMINATION,
  size = 4,
  participantsCount = size,
  format = tieFormat,
}: {
  eventType?: typeof TEAM | typeof SINGLES | typeof DOUBLES;
  requirePlayers?: boolean;
  attach?: boolean;
  drawType?: string;
  size?: number;
  participantsCount?: number;
  format?: typeof tieFormat;
} = {}) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawType,
          drawSize: size,
          ...(drawType === AD_HOC && { automated: true, roundsCount: 2 }),
          participantsCount,
          eventType,
          ...(eventType === TEAM && { tieFormat: format }),
        },
      ],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  expect(
    engine.attachPolicies({
      policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: requirePlayers } },
    }).success,
  ).toBe(true);
  if (eventType === TEAM && attach)
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
}
const matches = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
const at = (roundNumber: number, roundPosition: number) =>
  defined(
    matches().find(
      (m) => !m.matchUpTieId && m.roundNumber === roundNumber && m.roundPosition === roundPosition && m.stage === MAIN,
    ),
  );
const lineOf = (m: HydratedMatchUp, n = 0) => defined(m.tieMatchUps?.[n]);
const send = (
  { matchUpId }: { matchUpId: string },
  outcome: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 },
) => {
  expect(engine.setMatchUpStatus({ matchUpId, drawId, outcome }).success).toBe(true);
};
const stopped: MatchUpOutcome[] = [{ matchUpStatus: ABANDONED }, { matchUpStatus: CANCELLED }];
const decisions = [1, 2].map((winningSide): MatchUpOutcome => {
  const overtime = { decidedIn: 'EXTERNAL', decidedBy: { method: 'OFFICIAL_DECISION' } };
  const score: MatchUpOutcome['score'] & { overtime: typeof overtime } = { overtime };
  return { winningSide, matchUpStatus: COMPLETED, score };
});
const lineExits = ([WALKOVER, DEFAULTED] as const).flatMap((matchUpStatus) =>
  [1, 2].map((winningSide) => ({ matchUpStatus, winningSide })),
);
const teamExits: MatchUpOutcome[] = [
  ...lineExits,
  ...[1, 2].map((winningSide): MatchUpOutcome => ({ matchUpStatus: RETIRED, winningSide })),
  { matchUpStatus: DOUBLE_WALKOVER },
  { matchUpStatus: DOUBLE_DEFAULT },
];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

// Submit the exact payload on an independent copy of the standing results.
// A query never changes the record or tries out the old writer to discover an action.
function offers({ matchUpId }: { matchUpId: string }, expected: MatchUpOutcome[], automatic = false) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-18T11:00:00Z'));
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
  const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(legacy, 'setMatchUpState').mockClear();
  const { validActions, error } = engine.matchUpActions({ drawId, matchUpId });
  expect(error).toBeUndefined();
  expect(storedRecord()).toStrictEqual(before);
  expect(notice).not.toHaveBeenCalled();
  expect(copied).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  if (automatic) expect(validActions?.some((a) => a.type === SCORE)).toBe(false);
  const actions = defined(validActions).filter(
    (a) => (a.type === EXIT || a.type === STATUS) && (a.payload?.outcome as MatchUpOutcome | undefined)?.matchUpStatus,
  );
  const complete = expected.map((outcome) => ({
    type:
      outcome.matchUpStatus === COMPLETED || outcome.matchUpStatus === ABANDONED || outcome.matchUpStatus === CANCELLED
        ? STATUS
        : EXIT,
    method: SCORE_METHOD,
    payload: { drawId, matchUpId, outcome },
  }));
  expect(actions.map(({ method, payload, type }) => ({ method, payload, type }))).toEqual(
    expect.arrayContaining(complete),
  );
  expect(actions).toHaveLength(expected.length);
  for (const action of actions) {
    expect(engine.setState(structuredClone(before)).success).toBe(true);
    notice.mockClear();
    const payload = action.payload as { drawId: string; matchUpId: string; outcome: MatchUpOutcome };
    const result = engine.setMatchUpStatus(payload);
    expect(result.error, JSON.stringify(payload)).toBeUndefined();
    expect(result.success).toBe(true);
    const after = defined(matches().find((m) => m.matchUpId === matchUpId));
    expect(after.matchUpStatus).toBe(payload.outcome.matchUpStatus);
    expect(after.winningSide).toBe(payload.outcome.winningSide);
    const submitted = structuredClone(storedRecord());
    expect(notice).toHaveBeenCalled();
    const requested = defined(
      expected.find(
        (o) => o.matchUpStatus === payload.outcome.matchUpStatus && o.winningSide === payload.outcome.winningSide,
      ),
    );
    expect(engine.setState(structuredClone(before)).success).toBe(true);
    const direct = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(requested) });
    expect(direct).toStrictEqual(result);
    expect(storedRecord()).toStrictEqual(submitted);
  }
  expect(engine.setState(before).success).toBe(true);
  vi.useRealTimers();
  return validActions;
}

it('offers scoring on an ad hoc line with both players supplied by the line-ups', () => {
  start({ drawType: AD_HOC, size: 8 });
  const team = defined(matches().find((m) => m.tieMatchUps?.length));
  const line = lineOf(team);
  expect(line.sides?.filter((side) => side.participantId)).toHaveLength(2);
  const actions = offers(line, [...stopped, ...lineExits]);
  expect(actions?.some((action) => action.type === SCORE)).toBe(true);
  expect(actions?.some((action) => action.type === STATUS && !action.payload)).toBe(true);
  send(line, { winningSide: 1 });
  offers(team, [...stopped, ...teamExits], true);
});

it.each([SINGLES, DOUBLES, TEAM] as const)(
  'offers called-off statuses before either arrival and after the first in %s',
  (eventType) => {
    start({ eventType });
    offers(at(2, 1), stopped, true);
    send(at(1, 1));
    offers(at(2, 1), stopped, true);
  },
);
it.each([SINGLE_ELIMINATION, ROUND_ROBIN])('offers each team exit with both teams present in %s', (drawType) => {
  start({ drawType });
  const team = defined(matches().find((m) => m.tieMatchUps && m.sides?.every((s) => s.participantId)));
  offers(team, [...stopped, ...teamExits], true);
  send(lineOf(team), { winningSide: 1 });
  offers(team, [...stopped, ...teamExits], true);
});
function offersForOnlyTeam(canExit = true) {
  const final = at(2, 1);
  const teams = defined(final.sides).filter((side) => side.participantId);
  expect(teams).toHaveLength(1);
  const exits = canExit ? lineExits.filter((exit) => exit.winningSide === teams[0].sideNumber) : [];
  expect(exits).toHaveLength(canExit ? 2 : 0);
  offers(lineOf(final), [...stopped, ...exits]);
}

it.each([true, false])('offers a line exit only to the team present, require players %s', (requirePlayers) => {
  start({ requirePlayers });
  offers(lineOf(at(2, 1)), stopped);
  send(at(1, 1));
  offersForOnlyTeam();
  offers(lineOf(at(1, 2)), [...stopped, ...lineExits]);
  start({ requirePlayers });
  send(at(1, 2));
  offersForOnlyTeam();
});
it.each([true, false])('checks a line without assigned players, require players %s', (requirePlayers) => {
  start({ requirePlayers, attach: false });
  const expected = requirePlayers ? stopped : [...stopped, ...lineExits];
  offers(lineOf(at(1, 2)), expected);
  send(at(1, 1));
  offersForOnlyTeam(!requirePlayers);
});
it('offers nothing on a team BYE or its lines', () => {
  start({ participantsCount: 3 });
  const bye = defined(matches().find((m) => m.tieMatchUps && m.matchUpStatus === BYE));
  offers(bye, [], true);
  offers(lineOf(bye), []);
});
it('preserves a winner who has played on while allowing the other lines to finish', () => {
  start();
  send(lineOf(at(1, 1)), { winningSide: 1 });
  send(lineOf(at(1, 1), 1), { winningSide: 1 });
  send(at(1, 2));
  send(lineOf(at(2, 1)), { winningSide: 2 });
  offers(
    at(1, 1),
    teamExits.filter((o) => 'winningSide' in o && o.winningSide === 1),
    true,
  );
  offers(
    lineOf(at(1, 1)),
    lineExits.filter((o) => o.winningSide === 1),
  );
  offers(lineOf(at(1, 1), 2), [...stopped, ...lineExits]);
});

function partlyPositionedTeams() {
  const format = {
    collectionDefinitions: [{ ...tieFormat.collectionDefinitions[0], matchUpCount: 2 }],
    winCriteria: { valueGoal: 1.5 },
  };
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: format, automated: false }],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  const { event, drawDefinition } = engine.getEvent({ drawId });
  const structureId = defined(drawDefinition?.structures?.[0]).structureId;
  for (const drawPosition of [1, 2]) {
    const participantId = defined(event?.entries?.[drawPosition - 1]).participantId;
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  }
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  send(lineOf(at(1, 1)), { winningSide: 1 });
  send(lineOf(at(1, 1), 1), { winningSide: 2 });
  expect(
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireAllPositionsAssigned: true } } })
      .success,
  ).toBe(true);
  return at(1, 1);
}

it('offers both called-off statuses while positions are still required', () => {
  const level = partlyPositionedTeams();
  offers(at(2, 1), stopped, true);
  offers(level, stopped, true);
  offers(lineOf(level), stopped, true);
});

it('withholds and refuses scores, exits and official decisions until all positions are assigned', () => {
  const level = partlyPositionedTeams();
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
  function closed({ matchUpId }: { matchUpId: string }, outcomes: MatchUpOutcome[]) {
    const { validActions } = engine.matchUpActions({ drawId, matchUpId });
    expect(
      defined(validActions).some(
        (a) =>
          a.type === SCORE ||
          a.type === EXIT ||
          (a.payload?.outcome as MatchUpOutcome | undefined)?.matchUpStatus === COMPLETED,
      ),
    ).toBe(false);
    for (const outcome of outcomes) {
      const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome) });
      expect(result.error, JSON.stringify(outcome)).toEqual(MISSING_ASSIGNMENTS);
      expect(storedRecord()).toStrictEqual(before);
      expect(notice).not.toHaveBeenCalled();
    }
  }
  closed(level, [...teamExits, ...decisions]);
  closed(lineOf(level), [{ winningSide: 1 }, ...lineExits]);
});

it('offers both official decisions only when the lines finish level and unresolved', () => {
  start({
    format: {
      collectionDefinitions: [{ ...tieFormat.collectionDefinitions[0], matchUpCount: 2 }],
      winCriteria: { valueGoal: 1.5 },
    },
  });
  send(lineOf(at(1, 1)), { winningSide: 1 });
  offers(at(1, 1), [...stopped, ...teamExits], true);
  send(lineOf(at(1, 1), 1), { winningSide: 2 });
  offers(at(1, 1), [...stopped, ...teamExits, ...decisions], true);
});

it('keeps changes to a carried exit at its origin', () => {
  start({ drawType: FIRST_ROUND_LOSER_CONSOLATION, size: 8 });
  const source = at(1, 1);
  const outcome = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
  expect(
    engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome, propagateExitStatus: true }).success,
  ).toBe(true);
  const receiver = defined(matches().find((m) => m.stage !== MAIN && m.tieMatchUps && m.matchUpStatus === WALKOVER));
  offers(receiver, [], true);
  offers(lineOf(receiver), []);
});

it('does not offer to call off a match whose winner has already played on', () => {
  start({ eventType: SINGLES });
  send(at(1, 1));
  send(at(1, 2));
  send(at(2, 1));
  const actions = offers(at(1, 1), []);
  expect(actions?.some((a) => a.type === SCORE)).toBe(true);
});

it('keeps the status and exit forms but suppresses complete calls under a scheduling-only policy', () => {
  start();
  const policyDefinitions = {
    [POLICY_TYPE_MATCHUP_ACTIONS]: {
      enabledStructures: [{ stages: [MAIN], stageSequences: [1], enabledActions: [SCHEDULE] }],
    },
  };
  const actionsFor = ({ matchUpId }: HydratedMatchUp, restricted: boolean) => {
    const { error, validActions } = engine.matchUpActions({
      drawId,
      matchUpId,
      ...(restricted && { policyDefinitions }),
    });
    expect(error).toBeUndefined();
    return defined(validActions).filter((action) => action.type === STATUS || action.type === EXIT);
  };
  const first = at(1, 1);
  const complete = actionsFor(first, false).filter(
    (action) => (action.payload?.outcome as MatchUpOutcome | undefined)?.matchUpStatus,
  );
  expect(complete.map((action) => action.type)).toEqual(expect.arrayContaining([STATUS, EXIT]));
  expect(actionsFor(first, true)).toStrictEqual([{ type: STATUS }]);

  send(first);
  const forms = actionsFor(at(2, 1), true);
  expect(forms).toHaveLength(1);
  expect(forms[0]).toMatchObject({
    type: EXIT,
    payload: { matchUpStatuses: [WALKOVER, DEFAULTED], outcome: { matchUpStatus: undefined } },
  });
});
