import type { AsyncFactoryEngine } from '@Assemblies/engines/types/asyncEngineTypes';
import { competitionEngine, tournamentEngine } from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, expectTypeOf, it } from 'vitest';

// types
import type { MatchUp } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type Hydrated = HydratedMatchUp[] | undefined;
type Stored = MatchUp[] | undefined;

/**
 * Every public matchUp getter that takes `inContext` is typed by the context it returns: `inContext: true` gives
 * hydrated matchUps, `inContext: false` stored ones, and an omitted `inContext` the getter's default.
 */
function hydratedByDefault() {
  const drawId = 'drawId';
  const matchUpId = 'matchUpId';

  expectTypeOf(competitionEngine.allCompetitionMatchUps().matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(competitionEngine.allCompetitionMatchUps({ inContext: true }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(competitionEngine.allCompetitionMatchUps({ inContext: false }).matchUps).toEqualTypeOf<Stored>();

  expectTypeOf(competitionEngine.getCompetitionMatchUps().upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(
    competitionEngine.getCompetitionMatchUps({ inContext: true }).upcomingMatchUps,
  ).toEqualTypeOf<Hydrated>();
  expectTypeOf(competitionEngine.getCompetitionMatchUps({ inContext: false }).upcomingMatchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.allTournamentMatchUps().matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allTournamentMatchUps({ inContext: false }).matchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.tournamentMatchUps().upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.tournamentMatchUps({ inContext: true }).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.tournamentMatchUps({ inContext: false }).upcomingMatchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.findMatchUp({ matchUpId }).matchUp).toEqualTypeOf<HydratedMatchUp | undefined>();
  expectTypeOf(tournamentEngine.findMatchUp({ matchUpId, drawId, inContext: true }).matchUp).toEqualTypeOf<
    HydratedMatchUp | undefined
  >();
  expectTypeOf(tournamentEngine.findMatchUp({ matchUpId, inContext: false }).matchUp).toEqualTypeOf<
    MatchUp | undefined
  >();
}

function storedByDefault() {
  const drawId = 'drawId';
  const eventId = 'eventId';
  const structureId = 'structureId';

  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId }).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId, inContext: false }).matchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.allEventMatchUps({ eventId }).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf(tournamentEngine.allEventMatchUps({ eventId, inContext: true }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allEventMatchUps({ eventId, inContext: false }).matchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.drawMatchUps({ drawId }).upcomingMatchUps).toEqualTypeOf<Stored>();
  expectTypeOf(tournamentEngine.drawMatchUps({ drawId, inContext: true }).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.drawMatchUps({ drawId, inContext: false }).upcomingMatchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.eventMatchUps({ eventId }).upcomingMatchUps).toEqualTypeOf<Stored>();
  expectTypeOf(tournamentEngine.eventMatchUps({ eventId, inContext: true }).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.eventMatchUps({ eventId, inContext: false }).upcomingMatchUps).toEqualTypeOf<Stored>();

  expectTypeOf(tournamentEngine.getAllDrawMatchUps({ drawId }).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf(tournamentEngine.getAllDrawMatchUps({ drawId, inContext: true }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.getAllDrawMatchUps({ drawId, inContext: false }).matchUps).toEqualTypeOf<Stored>();

  const structure = { drawId, structureId };
  expectTypeOf(tournamentEngine.getAllStructureMatchUps(structure).matchUps).toEqualTypeOf<MatchUp[]>();
  expectTypeOf(tournamentEngine.getAllStructureMatchUps({ ...structure, inContext: true }).matchUps).toEqualTypeOf<
    HydratedMatchUp[]
  >();
  expectTypeOf(tournamentEngine.getAllStructureMatchUps({ ...structure, inContext: false }).matchUps).toEqualTypeOf<
    MatchUp[]
  >();
}

/**
 * `nextMatchUps` adds attributes that exist only in context (`winnerTo`, `loserTo`, `sidesTo`, `potentialParticipants`),
 * so the call returns hydrated matchUps whatever `inContext` says; a filter answered from context does not.
 */
function nextMatchUpsHydrates() {
  const drawId = 'drawId';
  const eventId = 'eventId';
  const matchUpId = 'matchUpId';
  const structureId = 'structureId';
  const next = { inContext: false, nextMatchUps: true } as const;

  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId, ...next }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId, nextMatchUps: true }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.getAllDrawMatchUps({ drawId, ...next }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allEventMatchUps({ eventId, ...next }).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.drawMatchUps({ drawId, ...next }).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.eventMatchUps({ eventId, ...next }).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.allTournamentMatchUps(next).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.tournamentMatchUps(next).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(competitionEngine.allCompetitionMatchUps(next).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(competitionEngine.getCompetitionMatchUps(next).upcomingMatchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf(tournamentEngine.findMatchUp({ matchUpId, ...next }).matchUp).toEqualTypeOf<
    HydratedMatchUp | undefined
  >();

  const contextFilters = { roundNumbers: [1] };
  const matchUpFilters = { readyToScore: true };
  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId, contextFilters }).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf(
    tournamentEngine.allTournamentMatchUps({ inContext: false, contextFilters }).matchUps,
  ).toEqualTypeOf<Stored>();
  expectTypeOf(
    tournamentEngine.getAllStructureMatchUps({ drawId, structureId, matchUpFilters }).matchUps,
  ).toEqualTypeOf<MatchUp[]>();
}

/** A `boolean` that is not known to be `true` may select stored matchUps: the call is typed as the stored one. */
function undecidedContext(inContext: boolean) {
  expectTypeOf(tournamentEngine.allTournamentMatchUps({ inContext }).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf(tournamentEngine.allDrawMatchUps({ drawId: 'drawId', inContext }).matchUps).toEqualTypeOf<Stored>();
}

async function asyncEngine(engine: AsyncFactoryEngine) {
  expectTypeOf((await engine.allTournamentMatchUps()).matchUps).toEqualTypeOf<Hydrated>();
  expectTypeOf((await engine.allTournamentMatchUps({ inContext: false })).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf((await engine.allDrawMatchUps({ drawId: 'drawId' })).matchUps).toEqualTypeOf<Stored>();
  expectTypeOf(
    (await engine.allDrawMatchUps({ drawId: 'drawId', inContext: true })).matchUps,
  ).toEqualTypeOf<Hydrated>();
  expectTypeOf((await engine.findMatchUp({ matchUpId: 'matchUpId' })).matchUp).toEqualTypeOf<
    HydratedMatchUp | undefined
  >();
}

describe('matchUp getters typed by context', () => {
  it('declares each call form', () => {
    // the type assertions are checked by the compiler; these only keep the functions referenced
    for (const check of [hydratedByDefault, storedByDefault, nextMatchUpsHydrates, undecidedContext, asyncEngine])
      expect(check).toBeTypeOf('function');
  });

  it('returns what each call form declares', () => {
    const {
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const hydrated = (matchUp?: MatchUp) => !!matchUp && 'structureId' in matchUp;

    expect(hydrated(tournamentEngine.allTournamentMatchUps().matchUps?.[0])).toEqual(true);
    expect(hydrated(tournamentEngine.allTournamentMatchUps({ inContext: false }).matchUps?.[0])).toEqual(false);
    expect(hydrated(tournamentEngine.allDrawMatchUps({ drawId }).matchUps?.[0])).toEqual(false);
    expect(hydrated(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps?.[0])).toEqual(true);
    expect(hydrated(tournamentEngine.allEventMatchUps({ eventId }).matchUps?.[0])).toEqual(false);
    expect(hydrated(tournamentEngine.allEventMatchUps({ eventId, inContext: true }).matchUps?.[0])).toEqual(true);
  });
});
