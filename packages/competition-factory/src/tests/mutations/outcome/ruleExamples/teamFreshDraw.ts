import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants and types
import type { DrawDefinition, Event, MatchUp, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/eventConstants';

/**
 * Team draws for examples of result entry, built and read through public calls only.
 *
 * `standing()` reads what a draw holds: the places, and for every team match its status, winner, score, teams and
 * lines with the players who play them, plus the standings of every group. An example plays a history on one draw,
 * then builds a second draw of the same shape in which only the results still standing are entered, and expects the
 * two readings to be equal.
 *
 * The players of a line are the line-up as a reader of the draw sees it. A team match can also store its own copy of
 * a team's line-up; a copy is made when a result is first entered there and is kept when that result is cleared, so
 * two histories that leave the same results can leave different copies. `standing({ lineUpCopies: true })` adds the
 * stored copies for the examples that are about them.
 */

/** three singles lines, the first team to win two wins the team match */
export const threeSingles = {
  collectionDefinitions: [
    {
      matchUpFormat: 'SET3-S:6/TB7',
      collectionName: 'Singles',
      collectionId: 'singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
    },
  ],
  winCriteria: { valueGoal: 2 },
};

/** two singles lines that can finish level at 1-1; neither team wins on the lines alone when they do */
export const twoSingles = {
  collectionDefinitions: [{ ...threeSingles.collectionDefinitions[0], matchUpCount: 2 }],
  winCriteria: { valueGoal: 1.5 },
};

/** a result is taken away */
export const CLEAR: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

/** how an outside decision on a level team match is described */
export const officialDecision = { decidedIn: 'EXTERNAL', decidedBy: { method: 'OFFICIAL_DECISION' } } as const;

type Extra = {
  propagateExitStatus?: boolean;
  disableAutoCalc?: boolean;
  enableAutoCalc?: boolean;
  [key: string]: unknown;
};

type DrawOptions = {
  drawType?: string;
  drawSize?: number;
  tieFormat?: object;
  drawId?: string;
  lineUps?: boolean;
  policyDefinitions?: object;
  drawProfile?: object;
};

/** a copy without keys that hold nothing, so that an absent key and an empty one read the same */
export function plain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => plain(item ?? null)) as T;
  if (value && typeof value === 'object') {
    const kept = Object.entries(value).filter(([, held]) => held !== undefined);
    return Object.fromEntries(kept.map(([key, held]) => [key, plain(held)])) as T;
  }
  return value;
}

/** a structure holds its own matches, or it holds groups which hold them */
const parts = (structure: Structure): Structure[] => {
  const groups = structuresOf(structure);
  return groups?.length ? groups : [structure];
};

function storedDraw(drawId: string): DrawDefinition {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  if (!drawDefinition) throw new Error('no draw ' + drawId);
  return drawDefinition;
}

/** every structure in the order the draw lists them, each with its groups (or itself) */
function layout(drawId: string) {
  const draw = storedDraw(drawId);
  const fed = new Set((draw.links ?? []).map((link) => link.target.structureId));
  return (draw.structures ?? []).map((structure, index) => {
    const groups = parts(structure).map((part) => ({
      matchUps: matchUpsOf(part) ?? [],
      positionAssignments: positionAssignmentsOf(part) ?? [],
    }));
    return {
      index,
      structure,
      /** true when the structure holds groups */
      grouped: !!structuresOf(structure)?.length,
      /** true when a link brings teams here from another structure */
      fedByLinks: fed.has(structure.structureId),
      /** the places of the structure, those of its groups included */
      positionAssignments: groups.flatMap((part) => part.positionAssignments),
      parts: groups,
    };
  });
}

function place(drawId: string, matchUpId: string) {
  for (const { index, parts: groups } of layout(drawId)) {
    for (const [group, part] of groups.entries()) {
      for (const matchUp of part.matchUps) {
        if (matchUp.matchUpId === matchUpId) return { index, group, matchUp, part };
      }
    }
  }
  return undefined;
}

function compareTeamMatchUps(a: { at: (number | undefined)[] }, b: { at: (number | undefined)[] }) {
  for (let i = 0; i < a.at.length; i++) {
    const difference = (a.at[i] ?? 0) - (b.at[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const tallyOf = (assignment: PositionAssignment) =>
  (assignment as any).tally ?? assignment.extensions?.find(({ name }) => name === 'tally')?.value;

function lineReading(line: MatchUp, hydrated?: HydratedMatchUp) {
  return {
    line: [line.collectionId, line.collectionPosition].join(' '),
    matchUpStatus: line.matchUpStatus,
    winningSide: line.winningSide,
    ...('score' in line && { score: line.score }),
    players: hydrated?.sides?.map((side) => [side.sideNumber, side.participantId ?? null]),
  };
}

/** what one draw holds, without ids of matches or times: only what a reader of the draw can tell apart */
export function standing(drawId: string, { lineUpCopies = false }: { lineUpCopies?: boolean } = {}) {
  const hydrated = new Map<string, HydratedMatchUp>();
  for (const matchUp of tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []) {
    hydrated.set(matchUp.matchUpId, matchUp);
    for (const line of matchUp.tieMatchUps ?? []) hydrated.set(line.matchUpId, line);
  }
  const structures = layout(drawId);
  const places = structures.flatMap(({ index, parts: groups }) =>
    groups.map((part, group) => ({
      at: [index, group],
      assignments: part.positionAssignments.map(({ drawPosition, participantId, bye, qualifier }) => ({
        drawPosition,
        participantId,
        bye,
        qualifier,
      })),
    })),
  );
  const standings = structures.flatMap(({ index, grouped, parts: groups }) =>
    grouped
      ? groups.map((part, group) => ({
          at: [index, group],
          tallies: part.positionAssignments.map((assignment) => ({
            drawPosition: assignment.drawPosition,
            tally: tallyOf(assignment),
          })),
        }))
      : [],
  );
  const matches = structures
    .flatMap(({ index, parts: groups }) =>
      groups.flatMap((part, group) =>
        part.matchUps
          .filter((matchUp) => matchUp.tieMatchUps)
          .map((matchUp) => {
            const seen = hydrated.get(matchUp.matchUpId);
            const positions = [...(matchUp.drawPositions ?? [])].map((p) => p ?? 0).sort((a, b) => a - b);
            return {
              at: [index, group, matchUp.roundNumber, matchUp.roundPosition, ...positions],
              drawPositions: matchUp.drawPositions,
              matchUpStatus: matchUp.matchUpStatus,
              winningSide: matchUp.winningSide,
              ...('score' in matchUp && { score: matchUp.score }),
              teams: (seen?.sides ?? [])
                .filter((side) => side.participantId || side.bye)
                .map(({ sideNumber, participantId, bye }) => ({ sideNumber, participantId, bye })),
              ...(lineUpCopies && {
                lineUpCopies: (matchUp.sides ?? [])
                  .filter((side) => side.lineUp?.length)
                  .map((side) => ({
                    sideNumber: side.sideNumber,
                    lineUp: [...(side.lineUp ?? [])].sort((a, b) => a.participantId.localeCompare(b.participantId)),
                  })),
              }),
              lines: [...(matchUp.tieMatchUps ?? [])]
                .sort(
                  (a, b) =>
                    (a.collectionId ?? '').localeCompare(b.collectionId ?? '') ||
                    (a.collectionPosition ?? 0) - (b.collectionPosition ?? 0),
                )
                .map((line) => lineReading(line, hydrated.get(line.matchUpId))),
            };
          }),
      ),
    )
    .sort(compareTeamMatchUps);
  return plain({ places, standings, matches });
}

/** Build a team draw and return the calls an example needs. Every read asks the engine again. */
export function teamDraw({
  drawType,
  drawSize = 4,
  tieFormat = threeSingles,
  drawId = 'rule-example',
  lineUps = true,
  policyDefinitions,
  drawProfile,
}: DrawOptions = {}) {
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize, drawType, drawId, tieFormat, eventType: TEAM, ...drawProfile } as any],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success, JSON.stringify(generated.error)).toBe(true);
  if (policyDefinitions) expect(tournamentEngine.attachPolicies({ policyDefinitions }).success).toBe(true);
  if (lineUps) {
    expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
  }

  const teamMatchUps = (): HydratedMatchUp[] =>
    (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter(
      (m: HydratedMatchUp) => m.tieMatchUps,
    );

  /** the team match at a round and position of the structure the draw lists at `structure` (0 is the first) */
  function dual(roundNumber: number, roundPosition: number, structure = 0): HydratedMatchUp {
    const found = teamMatchUps().find(
      (m) =>
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition &&
        place(drawId, m.matchUpId)?.index === structure,
    );
    if (!found) throw new Error(`no team match ${roundNumber}/${roundPosition} in structure ${structure}`);
    return found;
  }

  /** the team match of a group that two places of the group share */
  function groupDual(drawPositions: [number, number], structure = 0): HydratedMatchUp {
    const found = teamMatchUps().find(
      (m) =>
        place(drawId, m.matchUpId)?.index === structure &&
        drawPositions.every((position) => m.drawPositions?.includes(position)),
    );
    if (!found) throw new Error(`no team match between places ${drawPositions}`);
    return found;
  }

  const read = (matchUpId: string): HydratedMatchUp => {
    for (const m of teamMatchUps()) {
      if (m.matchUpId === matchUpId) return m;
      const line = m.tieMatchUps?.find((l) => l.matchUpId === matchUpId);
      if (line) return line;
    }
    throw new Error('no match ' + matchUpId);
  };

  /** what the record itself stores for a team match or line (a hydrated read fills in keys that are not stored) */
  const kept = (matchUpId: string): MatchUp => {
    for (const { parts: groups } of layout(drawId)) {
      for (const part of groups) {
        for (const m of part.matchUps) {
          if (m.matchUpId === matchUpId) return m;
          const line = m.tieMatchUps?.find((l) => l.matchUpId === matchUpId);
          if (line) return line;
        }
      }
    }
    throw new Error('no match ' + matchUpId);
  };

  /** the id of line `n` (from 1) of a team match */
  const line = (of: { matchUpId: string }, n: number): string => {
    const lines = [...(read(of.matchUpId).tieMatchUps ?? [])].sort(
      (a, b) =>
        (a.collectionId ?? '').localeCompare(b.collectionId ?? '') ||
        (a.collectionPosition ?? 0) - (b.collectionPosition ?? 0),
    );
    const found = lines[n - 1];
    if (!found) throw new Error('no line ' + n);
    return found.matchUpId;
  };

  const call = (matchUpId: string, outcome: MatchUpOutcome | undefined, extra: Extra = {}) =>
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId, ...(outcome && { outcome: plain(outcome) }), ...extra });

  /** the call is accepted */
  const enter = (matchUpId: string, outcome: MatchUpOutcome | undefined, extra: Extra = {}) => {
    const result = call(matchUpId, outcome, extra);
    expect(result.success, JSON.stringify(result.error ?? result)).toBe(true);
    return result;
  };

  /** the call is refused and nothing in the tournament changes */
  const refuse = (matchUpId: string, outcome: MatchUpOutcome | undefined, extra: Extra = {}) => {
    const before = tournamentEngine.getTournament().tournamentRecord;
    const result = call(matchUpId, outcome, extra);
    expect(result.success, 'accepted: ' + JSON.stringify(outcome)).toBeUndefined();
    expect(result.error).toBeDefined();
    expect(tournamentEngine.getTournament().tournamentRecord).toStrictEqual(before);
    return result;
  };

  /** play lines of a team match: `winners[i]` wins line i + 1; 0 leaves that line alone */
  const playLines = (of: { matchUpId: string }, winners: number[]) => {
    for (const [i, winningSide] of winners.entries()) {
      if (winningSide) enter(line(of, i + 1), { winningSide });
    }
  };

  return {
    drawId,
    teamMatchUps,
    dual,
    groupDual,
    read,
    kept,
    line,
    call,
    enter,
    refuse,
    playLines,
    structures: () => layout(drawId),
    standing: (options?: { lineUpCopies?: boolean }) => standing(drawId, options),
  };
}

export type TeamDraw = ReturnType<typeof teamDraw>;

/**
 * Change the stored draw by hand, the way a record edited outside the engine arrives: the tournament is read, the
 * draw in it is edited, and the edited tournament is loaded again.
 */
export function editStoredDraw(drawId: string, edit: (draw: DrawDefinition) => void) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  const draw = (tournamentRecord?.events ?? [])
    .flatMap((event: Event) => event.drawDefinitions ?? [])
    .find((candidate: DrawDefinition) => candidate.drawId === drawId);
  if (!tournamentRecord || !draw) throw new Error('no draw ' + drawId);
  edit(draw);
  expect(tournamentEngine.setState(tournamentRecord).success).toBe(true);
}

/** the matches a stored structure holds, its groups included */
export const storedMatchUps = (structure: Structure): MatchUp[] =>
  parts(structure).flatMap((part) => matchUpsOf(part) ?? []);
