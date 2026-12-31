import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { createSeededRandom } from '@Tools/prng';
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
import { DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SCORE, SCORE_METHOD } from '@Constants/matchUpActionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpAction } from '@Query/drawDefinition/positionActions/actionPolicyUtils';
import type { LineUp, MatchUpOutcome } from '@Types/factoryTypes';
import type { TieFormat } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

// Keep sampling independent of the random numbers consumed by the engine.
let sample = createSeededRandom(1);

export const drawId = 'team-entry';
export const tieFormat: TieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
export const level: TieFormat = {
  collectionDefinitions: [
    { ...tieFormat.collectionDefinitions[0], matchUpCount: 1 },
    { collectionId: 'doubles', collectionName: 'Doubles', matchUpType: DOUBLES, matchUpCount: 1, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 1.5 },
};
export const aggregate = { ...tieFormat, winCriteria: { aggregateValue: true } };

type Setup = {
  attach?: boolean;
  manual?: boolean;
  seed?: number;
  carry?: boolean;
  size?: number;
  participantsCount?: number;
  groupSize?: number;
  format?: TieFormat | typeof aggregate;
  retirements?: boolean;
};

export function start(
  kind: string,
  { attach, manual, seed = 1, carry, size, participantsCount, groupSize, format = tieFormat, retirements }: Setup = {},
) {
  sample = createSeededRandom(seed);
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
          ...(participantsCount && { participantsCount }),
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

export function drawMatches() {
  return defined<HydratedMatchUp[]>(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps).filter(
    (m) => !m.matchUpTieId,
  );
}

export const teams = () => drawMatches().filter((m) => m.tieMatchUps?.length);

export function individual(eventType: typeof SINGLES | typeof DOUBLES, seed: number) {
  sample = createSeededRandom(seed);
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8, eventType }],
      policyDefinitions: { scoring: { propagateExitStatus: true } },
      nonRandom: seed,
      setState: true,
    }).success,
  ).toBe(true);
}

const enter = ({ matchUpId }: { matchUpId: string }, outcome: MatchUpOutcome) => {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.error, JSON.stringify({ matchUpId, outcome })).toBeUndefined();
  expect(result.success).toBe(true);
};

const entriesOf = (matches: HydratedMatchUp[]) => matches.flatMap((m) => [m, ...(m.tieMatchUps ?? [])]);

type Entry = { drawId: string; matchUpId: string; outcome: MatchUpOutcome };

// Try every complete entry against the same standing results. Requests on
// another match or line must not see the writes made by an earlier offer.
export function submitOffers(matches = drawMatches(), depth = 1, path: Entry[] = []): MatchUpOutcome[][] {
  const before = structuredClone(storedRecord());
  const offered = entriesOf(matches).map(({ matchUpId }) => {
    const { validActions, error } = engine.matchUpActions({ drawId, matchUpId });
    expect(error).toBeUndefined();
    return defined<MatchUpAction[]>(validActions).flatMap((action) => {
      // SCORE is an input form. The lone exit still asks which status to use.
      if (action.method !== SCORE_METHOD || action.type === SCORE || action.payload?.matchUpStatuses) return [];
      const payload = action.payload as Entry | undefined;
      expect(payload?.outcome?.matchUpStatus).toBeDefined();
      return [defined(payload)];
    });
  });
  expect(storedRecord()).toStrictEqual(before);
  // Follow one complete offer per step. Read the whole draw on the copy
  // it changed, then submit every offer there on another independent copy.
  const choices = offered.flat();
  const follow = depth > 1 ? choices[Math.floor(sample() * choices.length)] : undefined;
  for (const payload of choices) {
    expect(engine.setState(structuredClone(before)).success).toBe(true);
    const result = engine.setMatchUpStatus(structuredClone(payload));
    expect.soft(result.success, JSON.stringify({ path, payload, error: result.error })).toBe(true);
    if (result.success && payload === follow) submitOffers(drawMatches(), depth - 1, [...path, payload]);
  }
  expect(engine.setState(before).success).toBe(true);
  return offered.map((actions) => actions.map((payload) => payload.outcome));
}

export function step(match: { matchUpId: string }, outcome: MatchUpOutcome) {
  enter(match, outcome);
  const matches = drawMatches();
  // Follow a second offer as well on a seeded subset of the steps.
  const offered = submitOffers(matches, sample() < 1 / 16 ? 3 : 2);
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

export function walk(kind: string, index: number, attach: boolean, manual: boolean, carry: boolean) {
  const seed = index * 8 + Number(manual) * 4 + Number(attach) * 2 + Number(carry) + 1;
  const first = start(kind, { attach, manual, seed, carry });
  const winningSide = seed % 3 === 0 ? 2 : 1;
  if (attach && !manual) {
    const lines = defined(first.tieMatchUps);
    step(lines[0], { winningSide });
    step(lines[1], { winningSide });
  } else {
    step(first, manual ? { winningSide } : { matchUpStatus: WALKOVER, winningSide });
  }
  const other = otherTeam(first);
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
  if (later.length) {
    const next = later[seed % later.length];
    if (manual) manualScoring(next);
    step(next, { matchUpStatus: RETIRED, winningSide });
  }
}
