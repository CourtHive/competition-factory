import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import { describe, expect, it } from 'vitest';

// types
import type { MatchUp } from '@Types/tournamentTypes';

const groupKeys = ['abandonedMatchUps', 'completedMatchUps', 'upcomingMatchUps', 'pendingMatchUps', 'byeMatchUps'];
const ids = (matchUps: MatchUp[] = []) => matchUps.map(({ matchUpId }) => matchUpId);
const hydrationKeys = ['hasContext', 'drawId', 'eventId', 'structureId', 'tournamentId'];
const isStored = (matchUp: MatchUp) => hydrationKeys.every((key) => !(key in matchUp));

function setup(eventType: string) {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    nonRandom: 70,
    drawProfiles: [{ eventType, drawSize: 8 }],
    setState: true,
  });
  if (eventType === TEAM) {
    const attached = generateAndAttachLineUps(tournamentEngine, {
      scaleAccessor: {},
      exclusiveSingles: true,
      singlesOnly: true,
      eventId,
      drawId,
    });
    expect(attached.success).toBe(true);
  }
  const { tournamentRecord } = tournamentEngine.getTournament();
  const drawDefinition = tournamentRecord.events[0].drawDefinitions[0];
  const structureId = drawDefinition.structures[0].structureId;
  // every stored matchUp of the draw, lines included, as the record holds it
  const stored = new Map<string, MatchUp>(
    drawDefinition.structures
      .flatMap((structure) => structure.matchUps ?? [])
      .flatMap((matchUp) => [matchUp, ...(matchUp.tieMatchUps ?? [])])
      .map((matchUp) => [matchUp.matchUpId, matchUp]),
  );
  return { drawId, eventId, structureId, stored };
}

/** each returned matchUp is the stored matchUp, with none of the hydrated parent ids */
function expectStored(matchUps: MatchUp[] | undefined, stored: Map<string, MatchUp>) {
  expect(matchUps?.length).toBeGreaterThan(0);
  for (const matchUp of matchUps ?? []) {
    expect(isStored(matchUp)).toBe(true);
    expect(matchUp).toEqual(stored.get(matchUp.matchUpId));
  }
}

describe('a filter answered from context still returns the stored matchUps the caller asked for', () => {
  it.each([SINGLES, TEAM])('contextFilters on the %s draw getters', (eventType) => {
    const { drawId, eventId, stored } = setup(eventType);
    const contextFilters = { roundNumbers: [1] };

    const listGetters = {
      allDrawMatchUps: (inContext: boolean) => tournamentEngine.allDrawMatchUps({ drawId, contextFilters, inContext }),
      getAllDrawMatchUps: (inContext: boolean) =>
        tournamentEngine.getAllDrawMatchUps({ drawId, contextFilters, inContext }),
      allEventMatchUps: (inContext: boolean) =>
        tournamentEngine.allEventMatchUps({ eventId, contextFilters, inContext }),
      allTournamentMatchUps: (inContext: boolean) =>
        tournamentEngine.allTournamentMatchUps({ contextFilters, inContext }),
    };
    for (const [name, read] of Object.entries(listGetters)) {
      const hydrated = read(true).matchUps;
      const matchUps = read(false).matchUps;
      expect(ids(matchUps), name).toEqual(ids(hydrated));
      expectStored(matchUps, stored);
    }

    const groupedGetters = {
      drawMatchUps: (inContext: boolean) => tournamentEngine.drawMatchUps({ drawId, contextFilters, inContext }),
      eventMatchUps: (inContext: boolean) => tournamentEngine.eventMatchUps({ eventId, contextFilters, inContext }),
      tournamentMatchUps: (inContext: boolean) => tournamentEngine.tournamentMatchUps({ contextFilters, inContext }),
    };
    for (const [name, read] of Object.entries(groupedGetters)) {
      const hydrated = read(true);
      const result = read(false);
      // each matchUp is in the group the hydrated read put it in
      for (const key of groupKeys) expect(ids(result[key]), `${name} ${key}`).toEqual(ids(hydrated[key]));
      expectStored(
        groupKeys.flatMap((key) => result[key] ?? []),
        stored,
      );
    }
  });

  it.each([SINGLES, TEAM])('readiness and participant filters on the %s structure getter', (eventType) => {
    const { drawId, structureId, stored } = setup(eventType);
    const read = (inContext: boolean, filters: object) =>
      tournamentEngine.getAllStructureMatchUps({ drawId, structureId, inContext, ...filters });

    for (const filters of [
      { matchUpFilters: { readyToScore: true } },
      { contextFilters: { readyToScore: true } },
      { matchUpFilters: { hasParticipantsCount: 2 } },
      { contextFilters: { roundNumbers: [1] } },
    ]) {
      const hydrated = read(true, filters);
      const result = read(false, filters);
      expect(ids(result.matchUps), JSON.stringify(filters)).toEqual(ids(hydrated.matchUps));
      expectStored(result.matchUps, stored);
      for (const roundNumber of Object.keys(hydrated.roundMatchUps)) {
        expect(ids(result.roundMatchUps[roundNumber])).toEqual(ids(hydrated.roundMatchUps[roundNumber]));
      }
    }

    // a filter the stored matchUps answer is not affected
    const unfiltered = read(false, {});
    expectStored(unfiltered.matchUps, stored);
    expect(unfiltered.matchUps.length).toEqual(stored.size);
  });

  it('keeps the competitive profile a stored read adds', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    const contextProfile = { withCompetitiveness: true };
    const matchUps = tournamentEngine.allDrawMatchUps({
      contextFilters: { roundNumbers: [1] },
      inContext: false,
      contextProfile,
      drawId,
    }).matchUps;
    expect(matchUps?.length).toEqual(4);
    expect(matchUps?.every((matchUp) => isStored(matchUp) && matchUp.competitiveProfile?.competitiveness)).toBe(true);
  });
});

describe('nextMatchUps adds what only exists in context', () => {
  it('returns hydrated matchUps whatever inContext says', () => {
    const { drawId, eventId } = setup(SINGLES);
    const matchUpId = tournamentEngine.allDrawMatchUps({ drawId }).matchUps?.[0].matchUpId as string;

    const reads = [
      tournamentEngine.allDrawMatchUps({ drawId, inContext: false, nextMatchUps: true }).matchUps,
      tournamentEngine.getAllDrawMatchUps({ drawId, inContext: false, nextMatchUps: true }).matchUps,
      tournamentEngine.allEventMatchUps({ eventId, inContext: false, nextMatchUps: true }).matchUps,
      tournamentEngine.allTournamentMatchUps({ inContext: false, nextMatchUps: true }).matchUps,
      tournamentEngine.drawMatchUps({ drawId, inContext: false, nextMatchUps: true }).upcomingMatchUps,
      [tournamentEngine.findMatchUp({ matchUpId, inContext: false, nextMatchUps: true }).matchUp],
    ];
    for (const matchUps of reads) {
      expect(matchUps?.length).toBeGreaterThan(0);
      for (const matchUp of matchUps ?? []) {
        expect(matchUp?.hasContext).toBe(true);
        expect(matchUp?.drawId).toEqual(drawId);
        expect(matchUp?.structureId).toBeDefined();
      }
      // the upcoming matchUps a first round matchUp's winner goes to are named
      expect(matchUps?.some((matchUp) => matchUp?.winnerTo?.matchUpId)).toBe(true);
    }
  });
});
