import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants and types
import {
  AD_HOC,
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  QUALIFYING,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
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

function start(kind: string, attach: boolean, manual: boolean) {
  const qualifying = kind === QUALIFYING;
  const drawType = qualifying ? SINGLE_ELIMINATION : kind;
  const drawSize =
    kind === FIRST_MATCH_LOSER_CONSOLATION || kind === FIRST_ROUND_LOSER_CONSOLATION || kind === AD_HOC ? 8 : 4;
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
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  if (qualifying)
    expect(
      engine.attachPolicies({
        policyDefinitions: { progression: { autoPlaceQualifiers: true, autoRemoveQualifiers: true } },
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

// A different starting copy for every action. Earlier offers must never
// change which result a later one is trying to replace.
function submitOffers(team: HydratedMatchUp) {
  const before = structuredClone(storedRecord());
  const offered: MatchUpOutcome[][] = [];
  for (const { matchUpId } of [team, ...defined(team.tieMatchUps)]) {
    const { validActions, error } = engine.matchUpActions({ drawId, matchUpId });
    expect(error).toBeUndefined();
    const entries: MatchUpOutcome[] = [];
    for (const action of defined(validActions)) {
      if (action.method !== SCORE_METHOD) continue;
      const payload = action.payload as { drawId: string; matchUpId: string; outcome?: MatchUpOutcome } | undefined;
      if (!payload?.outcome?.matchUpStatus) continue;
      entries.push(payload.outcome);
      const result = engine.setMatchUpStatus(payload);
      const target = matchUpId === team.matchUpId ? 'team' : 'line';
      expect.soft(result, JSON.stringify({ target, outcome: payload.outcome })).toMatchObject({ success: true });
      expect(engine.setState(structuredClone(before)).success).toBe(true);
    }
    offered.push(entries);
  }
  return offered;
}

function playOn(team: HydratedMatchUp, kind: string, fromLines: boolean) {
  if (fromLines) {
    for (const line of defined(team.tieMatchUps).slice(0, 2)) enter(line, { winningSide: 1 });
  } else enter(team, { matchUpStatus: WALKOVER, winningSide: 1 });
  if (kind !== ROUND_ROBIN && kind !== AD_HOC && kind !== QUALIFYING) {
    const other = defined(teams().find((m) => m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === 2));
    enter(other, { matchUpStatus: WALKOVER, winningSide: 1 });
  }
  const winner = defined(team.sides?.find((s) => s.sideNumber === 1)?.participantId);
  const next = defined(
    teams().find(
      (m) => m.stage === MAIN && m.matchUpId !== team.matchUpId && m.sides?.some((s) => s.participantId === winner),
    ),
  );
  const otherSide = defined(next.sides?.find((s) => s.participantId && s.participantId !== winner)?.sideNumber);
  enter(next, { matchUpStatus: WALKOVER, winningSide: otherSide });
}

for (const kind of [
  SINGLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  ROUND_ROBIN,
  QUALIFYING,
  AD_HOC,
]) {
  for (const manual of [false, true]) {
    it.each([true, false])(
      `${kind} manual ${manual}, line-ups %s accepts every complete offer before and after the winner plays on`,
      (attach) => {
        const team = start(kind, attach, manual);
        const [dual, ...lines] = submitOffers(team);
        expect(lines).toHaveLength(3);
        expect(dual).toContainEqual({ matchUpStatus: WALKOVER, winningSide: 1 });
        for (const line of lines) expect(line.filter((o) => o.winningSide)).toHaveLength(attach ? 4 : 0);
        const fromLines = attach && !manual;
        playOn(team, kind, fromLines);
        const [after, ...remaining] = submitOffers(team);
        if (manual && !attach) for (const line of remaining) expect(line).toEqual([]);
        if (kind === FIRST_MATCH_LOSER_CONSOLATION) {
          expect(after).toContainEqual({ matchUpStatus: DEFAULTED, winningSide: 1 });
          expect(after).not.toContainEqual({ matchUpStatus: fromLines ? WALKOVER : RETIRED, winningSide: 1 });
        }
      },
    );
  }
}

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
  const [, ...lines] = submitOffers(team);
  expect(lines).toHaveLength(3);
  for (const line of lines) expect(line.filter((o) => o.winningSide)).toHaveLength(waived ? 4 : 0);
});
