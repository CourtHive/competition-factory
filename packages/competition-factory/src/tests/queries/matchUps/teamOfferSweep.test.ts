import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants and types
import {
  AD_HOC,
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
  DOUBLE_ELIMINATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  CONSOLATION,
  QUALIFYING,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  TO_BE_PLAYED,
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
  DOUBLE_WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { SCORE_METHOD } from '@Constants/matchUpActionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

const drawId = 'team-entry';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
afterEach(() => {
  engine.reset();
});

function start(kind: string, attach: boolean, manual: boolean, seed = 1, carry = false, size?: number) {
  const qualifying = kind === QUALIFYING;
  const drawType = qualifying ? SINGLE_ELIMINATION : kind;
  const drawSize =
    size ?? (([COMPASS, ROUND_ROBIN_WITH_PLAYOFF, FEED_IN_CHAMPIONSHIP] as string[]).includes(kind) ? 8 : 4);
  const qualifyingProfiles = [
    { roundTarget: 1, structureProfiles: [{ stageSequence: 1, drawSize: 4, qualifyingPositions: 2 }] },
  ];
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawType,
          drawSize,
          eventType: TEAM,
          tieFormat,
          ...(kind === AD_HOC && { automated: true, roundsCount: 2 }),
          ...(qualifying && { participantsCount: 2, qualifyingProfiles }),
        },
      ],
      nonRandom: seed,
      setState: true,
    }).success,
  ).toBe(true);
  expect(
    engine.attachPolicies({
      policyDefinitions: {
        scoring: { propagateExitStatus: carry },
        ...(qualifying && { progression: { autoPlaceQualifiers: true, autoRemoveQualifiers: true } }),
      },
    }).success,
  ).toBe(true);
  if (attach) expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const first = defined(teams().find((m) => m.stage === (qualifying ? QUALIFYING : MAIN) && m.roundNumber === 1));
  if (manual) expect(engine.disableTieAutoCalc({ drawId, matchUpId: first.matchUpId }).success).toBe(true);
  return first;
}

const teams = () =>
  defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps).filter((m) => m.tieMatchUps?.length);
const enter = ({ matchUpId }: { matchUpId: string }, outcome: MatchUpOutcome) => {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.error, JSON.stringify({ matchUpId, outcome })).toBeUndefined();
  expect(result.success).toBe(true);
};

// Try every complete entry against the same standing results. Requests on
// another match or line must not see the writes made by an earlier offer.
function submitOffers(matches = teams()) {
  const before = structuredClone(storedRecord());
  const entries = matches.flatMap((team) => [team, ...defined(team.tieMatchUps)]);
  const offered = entries.map(({ matchUpId }) => {
    const { validActions, error } = engine.matchUpActions({ drawId, matchUpId });
    expect(error).toBeUndefined();
    return defined(validActions).flatMap((action) => {
      if (action.method !== SCORE_METHOD) return [];
      const payload = action.payload as { drawId: string; matchUpId: string; outcome: MatchUpOutcome } | undefined;
      return payload?.outcome?.matchUpStatus ? [payload] : [];
    });
  });
  expect(storedRecord()).toStrictEqual(before);
  for (const payload of offered.flat()) {
    expect(engine.setState(structuredClone(before)).success).toBe(true);
    const result = engine.setMatchUpStatus(payload);
    expect.soft(result.success, JSON.stringify({ payload, error: result.error })).toBe(true);
  }
  expect(engine.setState(before).success).toBe(true);
  return offered.map((actions) => actions.map((payload) => payload.outcome));
}

function step(match: { matchUpId: string }, outcome: MatchUpOutcome) {
  enter(match, outcome);
  const offered = submitOffers();
  expect(offered.some((actions) => actions.length)).toBe(true);
}

function walk(first: HydratedMatchUp, seed: number, attach: boolean, manual: boolean, carry: boolean) {
  const winningSide = seed % 3 === 0 ? 2 : 1;
  if (attach && !manual) {
    const lines = defined(first.tieMatchUps);
    step(lines[0], { winningSide });
    step(lines[1], { winningSide });
  } else {
    step(first, manual ? { winningSide } : { matchUpStatus: WALKOVER, winningSide });
  }
  const other = defined(
    teams().find(
      (m) =>
        m.matchUpId !== first.matchUpId &&
        m.stage === first.stage &&
        !m.winningSide &&
        m.sides?.filter((s) => s.participantId).length === 2,
    ),
  );
  step(other, carry && seed % 3 !== 0 ? { matchUpStatus: DOUBLE_WALKOVER } : { matchUpStatus: WALKOVER, winningSide });
  // Follow a team that has moved on, including a qualifier entering Main.
  const played = new Set([first, other].flatMap((m) => m.sides?.map((side) => side.participantId) ?? []));
  const later = teams().filter(
    (m) =>
      !m.winningSide &&
      m.matchUpStatus === TO_BE_PLAYED &&
      m.sides?.filter((s) => s.participantId).length === 2 &&
      m.sides.some((s) => played.has(s.participantId)),
  );
  if (later.length) step(later[seed % later.length], { matchUpStatus: RETIRED, winningSide });
}

const kinds = [
  SINGLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
  DOUBLE_ELIMINATION,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  QUALIFYING,
  AD_HOC,
];
for (const [index, kind] of kinds.entries()) {
  for (const manual of [false, true]) {
    for (const attach of [false, true]) {
      it.each([false, true])(
        `${kind} manual ${manual}, line-ups ${attach}, carry %s accepts all entries after every step`,
        (carry) => {
          const seed = index * 8 + Number(manual) * 4 + Number(attach) * 2 + Number(carry) + 1;
          const first = start(kind, attach, manual, seed, carry);
          walk(first, seed, attach, manual, carry);
        },
      );
    }
  }
}

const at = (roundNumber: number, roundPosition: number, stage = MAIN) =>
  defined(teams().find((m) => m.stage === stage && m.roundNumber === roundNumber && m.roundPosition === roundPosition));
const won = { winningSide: 1 };
const walkover = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
function winFromLines(team: HydratedMatchUp) {
  for (const line of defined(team.tieMatchUps).slice(0, 2)) step(line, won);
}

it.each([true, false])(
  'keeps an entered result on the losing path when the original exit was carried %s',
  (carried) => {
    const first = start(FIRST_ROUND_LOSER_CONSOLATION, true, false, 1, true, 8);
    if (carried) step(first, walkover);
    else winFromLines(first);
    winFromLines(at(1, 2));
    if (carried) {
      winFromLines(at(1, 3));
      winFromLines(at(1, 4));
      step(at(1, 2, CONSOLATION), { matchUpStatus: RETIRED, winningSide: 1 });
    }
    const final = at(carried ? 2 : 1, 1, CONSOLATION);
    step(defined(final.tieMatchUps?.[0]), won);
    step(at(carried ? 2 : 1, 1, CONSOLATION), { matchUpStatus: RETIRED, winningSide: 1 });
    const [offered] = submitOffers([first]);
    const status = offered.filter((o) => o.winningSide === 1).map((o) => o.matchUpStatus);
    expect(status).toEqual(carried ? [WALKOVER, DEFAULTED] : [RETIRED]);
    // A standing receipt still protects the recorded result after the carry policy changes.
    if (carried) {
      expect(
        engine.attachPolicies({
          allowReplacement: true,
          policyDefinitions: { scoring: { propagateExitStatus: false } },
        }).success,
      ).toBe(true);
      expect(submitOffers([first])[0].filter((o) => o.winningSide === 1)).toEqual([]);
    }
  },
);

const calledOff = [{ matchUpStatus: ABANDONED }, { matchUpStatus: CANCELLED }] as const;
it('needs players to call off a line when the team would lose its win', () => {
  const first = start(SINGLE_ELIMINATION, false, false);
  const participantId = defined(first.sides?.[0].participantId);
  const { lineUps, participantsToAdd } = engine.generateLineUps({ drawId, useDefaultEventRanking: true });
  expect(
    engine.attachGeneratedLineUps({
      drawId,
      lineUps: { [participantId]: defined(lineUps?.[participantId]) },
      participantsToAdd,
    }).success,
  ).toBe(true);
  const lines = defined(first.tieMatchUps);
  step(lines[0], walkover);
  step(lines[1], walkover);
  const [, deciding, , spare] = submitOffers([first]);
  for (const status of calledOff) {
    expect(deciding).not.toContainEqual(status);
    expect(spare).toContainEqual(status);
  }
  step(lines[2], walkover);
  const [, kept] = submitOffers([first]);
  for (const status of calledOff) expect(kept).toContainEqual(status);
});

it.each([true, false])(
  'checks line calls after a double exit has carried a team to a played final, manual %s',
  (manual) => {
    const first = start(SINGLE_ELIMINATION, true, manual, 1, false, 8);
    if (!manual) step(defined(first.tieMatchUps?.[0]), won);
    step(first, { matchUpStatus: DOUBLE_WALKOVER });
    for (const position of [2, 3, 4]) step(at(1, position), walkover);
    step(at(2, 2), walkover);
    step(at(3, 1), walkover);
    const [, line] = submitOffers([first]);
    if (manual) expect(line).toEqual([]);
    else for (const status of calledOff) expect(line).toContainEqual(status);
  },
);

it.each([true, false])('keeps the feed eligibility after the winner plays on, decided by lines %s', (fromLines) => {
  const first = start(FIRST_MATCH_LOSER_CONSOLATION, fromLines, false, 1, false, 8);
  if (fromLines) winFromLines(first);
  else step(first, walkover);
  step(at(1, 2), walkover);
  step(at(2, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
  const [after] = submitOffers([first]);
  expect(after).toContainEqual({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(after).not.toContainEqual({ matchUpStatus: fromLines ? WALKOVER : RETIRED, winningSide: 1 });
});

it('withholds calls on empty lines after a manual win', () => {
  const first = start(SINGLE_ELIMINATION, false, true);
  const [, ...before] = submitOffers([first]);
  for (const line of before) expect(line.filter((o) => o.winningSide)).toEqual([]);
  step(first, walkover);
  const [, ...after] = submitOffers([first]);
  for (const line of after) expect(line).toEqual([]);
});

it.each([true, false])('uses the player requirement from entry when an event waiver is %s', (waived) => {
  const team = start(SINGLE_ELIMINATION, false, false);
  const state = structuredClone(storedRecord());
  const event = defined(state.events?.[0]);
  if (waived) event.appliedPolicies = { scoring: { requireParticipantsForScoring: false } };
  const structure = defined(event.drawDefinitions?.[0].structures?.[0]);
  structure.appliedPolicies = {
    scoring: waived ? { requireAllPositionsAssigned: false } : { requireParticipantsForScoring: false },
  };
  expect(engine.setState(state).success).toBe(true);
  const [, ...lines] = submitOffers([team]);
  expect(lines).toHaveLength(3);
  for (const line of lines) expect(line.filter((o) => o.winningSide)).toHaveLength(waived ? 4 : 0);
});
