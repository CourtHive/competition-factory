import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect } from 'vitest';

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
  QUALIFYING,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { SCORE, SCORE_METHOD } from '@Constants/matchUpActionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpAction } from '@Query/drawDefinition/positionActions/actionPolicyUtils';
import type { LineUp, MatchUpOutcome } from '@Types/factoryTypes';
import type { TieFormat } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

export const drawId = 'team-entry';
export const tieFormat: TieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
export const aggregate = { ...tieFormat, winCriteria: { aggregateValue: true } };

type Setup = {
  attach?: boolean;
  manual?: boolean;
  seed?: number;
  carry?: boolean;
  size?: number;
  groupSize?: number;
  format?: TieFormat | typeof aggregate;
  retirements?: boolean;
};

export function start(
  kind: string,
  { attach, manual, seed = 1, carry, size, groupSize, format = tieFormat, retirements }: Setup = {},
) {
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
          tieFormat: format,
          ...(groupSize && { structureOptions: { groupSize } }),
          ...(kind === AD_HOC && { automated: true, roundsCount: 2 }),
          ...(qualifying && { participantsCount: 2, qualifyingProfiles }),
        },
      ],
      nonRandom: seed,
      setState: true,
    }).success,
  ).toBe(true);
  if (carry !== undefined || qualifying)
    expect(
      engine.attachPolicies({
        policyDefinitions: {
          ...(carry !== undefined && {
            scoring: { propagateExitStatus: carry, propagateRetirementAsExit: retirements },
          }),
          ...(qualifying && { progression: { autoPlaceQualifiers: true, autoRemoveQualifiers: true } }),
        },
      }).success,
    ).toBe(true);
  if (attach) expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const first = defined(teams().find((m) => m.stage === (qualifying ? QUALIFYING : MAIN) && m.roundNumber === 1));
  if (manual) manualScoring(first);
  return first;
}

export function manualScoring({ matchUpId }: HydratedMatchUp) {
  expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
}

export const teams = () =>
  defined<HydratedMatchUp[]>(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps).filter(
    (m) => m.tieMatchUps?.length,
  );

const enter = ({ matchUpId }: { matchUpId: string }, outcome: MatchUpOutcome) => {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.error, JSON.stringify({ matchUpId, outcome })).toBeUndefined();
  expect(result.success).toBe(true);
};

const entriesOf = (matches: HydratedMatchUp[]) => matches.flatMap((team) => [team, ...defined(team.tieMatchUps)]);

// Try every complete entry against the same standing results. Requests on
// another match or line must not see the writes made by an earlier offer.
export function submitOffers(matches = teams()) {
  const before = structuredClone(storedRecord());
  const offered = entriesOf(matches).map(({ matchUpId }) => {
    const { validActions, error } = engine.matchUpActions({ drawId, matchUpId });
    expect(error).toBeUndefined();
    return defined<MatchUpAction[]>(validActions).flatMap((action) => {
      // SCORE is an input form. The lone exit still asks which status to use.
      if (action.method !== SCORE_METHOD || action.type === SCORE || action.payload?.matchUpStatuses) return [];
      const payload = action.payload as { drawId: string; matchUpId: string; outcome: MatchUpOutcome } | undefined;
      expect(payload?.outcome?.matchUpStatus).toBeDefined();
      return [defined(payload)];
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

export function step(match: { matchUpId: string }, outcome: MatchUpOutcome) {
  enter(match, outcome);
  const matches = teams();
  const offered = submitOffers(matches);
  expect(offered.some((actions) => actions.length)).toBe(true);
  return (target: HydratedMatchUp) => {
    const index = entriesOf(matches).findIndex((m) => m.matchUpId === target.matchUpId);
    return defined(offered[index]);
  };
}

export const kinds = [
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
export const won = { winningSide: 1 };
export const walkover = { matchUpStatus: WALKOVER, winningSide: 1 } as const;

export function winFromLines(team: HydratedMatchUp) {
  for (const line of defined(team.tieMatchUps).slice(0, 2)) step(line, won);
}

export function partial(team: HydratedMatchUp, both = false) {
  const { lineUps, participantsToAdd } = engine.generateLineUps({ drawId, useDefaultEventRanking: true });
  const [one, two] = defined(team.sides).map((side) => defined(side.participantId));
  const players = (id: string) => defined<LineUp>(lineUps?.[id]);
  // Only the first two lines get a line-up on one side, only the first on the other.
  const through = (id: string, last: number) =>
    players(id).filter((player) => player.collectionAssignments?.some((a) => a.collectionPosition <= last));
  expect(
    engine.attachGeneratedLineUps({
      drawId,
      participantsToAdd,
      lineUps: both ? { [one]: through(one, 2), [two]: through(two, 1) } : { [one]: players(one) },
    }).success,
  ).toBe(true);
}

export function otherTeam(first: HydratedMatchUp) {
  return defined(
    teams().find(
      (m) =>
        m.matchUpId !== first.matchUpId &&
        m.stage === first.stage &&
        !m.winningSide &&
        m.sides?.filter((s) => s.participantId).length === 2,
    ),
  );
}
