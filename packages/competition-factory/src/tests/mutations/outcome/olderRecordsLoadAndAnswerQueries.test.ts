import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { PACKAGE_ROOT } from '@Tests/testHarness/repoRoot';
import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { join } from 'node:path';

// types
import type { MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

/**
 * Records written by earlier versions, kept with the tests as real tournaments left them: results stored with
 * older status-code shapes and without a record of where each exit came from. Nothing is asked of them here but
 * to load and to answer the queries a report is made from. No result is entered, and no query changes a record.
 */
const directory = join(PACKAGE_ROOT, 'src', 'tests', 'testHarness');
const files = readdirSync(directory)
  .filter((file) => file.endsWith('.codes.json'))
  .sort((a, b) => a.localeCompare(b));

function recordOf(file: string): Tournament {
  const stored = JSON.parse(readFileSync(join(directory, file), 'utf8'));
  // one file keeps the record under a key of its own
  return stored.tournamentRecord ?? stored;
}

/** every matchUp a record stores in its draws, with the lines of team matches */
function storedMatchUps(record: Tournament) {
  const within = (structure: Structure): MatchUp[] => [
    ...(matchUpsOf(structure) ?? []).flatMap((matchUp) => [matchUp, ...(matchUp.tieMatchUps ?? [])]),
    ...(structuresOf(structure) ?? []).flatMap(within),
  ];
  return (record.events ?? []).flatMap((event) =>
    (event.drawDefinitions ?? []).flatMap((draw) => (draw.structures ?? []).flatMap(within)),
  );
}

afterEach(() => engine.reset());

it('the set holds records with results, team matches and exits', () => {
  const stored = files.flatMap((file) => storedMatchUps(recordOf(file)));
  expect(files.length).toBeGreaterThanOrEqual(16);
  expect(stored.length).toBeGreaterThan(2000);
  expect(stored.filter((matchUp) => matchUp.winningSide).length).toBeGreaterThan(500);
  expect(stored.filter((matchUp) => matchUp.tieMatchUps?.length).length).toBeGreaterThan(20);
  const statuses = new Set(stored.map((matchUp) => matchUp.matchUpStatus));
  for (const status of ['COMPLETED', 'RETIRED', 'WALKOVER', 'DEFAULTED', 'DOUBLE_WALKOVER', 'DOUBLE_DEFAULT', 'BYE']) {
    expect(statuses, status).toContain(status);
  }
  // written before exits recorded their source
  expect(stored.some((matchUp) => matchUp.sideExitProvenance)).toBe(false);
});

describe.each(files)('%s', (file) => {
  function load() {
    const record = recordOf(file);
    const result = engine.setState(structuredClone(record));
    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
    return record;
  }
  const held = () => defined(engine.getTournament().tournamentRecord);

  it('loads as it was stored', () => {
    const record = load();
    expect(held()).toStrictEqual(record);
  });

  it('reports every stored matchUp with the result it holds', () => {
    const record = load();
    const stored = storedMatchUps(record);
    const reported = engine.allTournamentMatchUps({ inContext: true });
    expect(reported.error).toBeUndefined();
    const shownMatchUps: HydratedMatchUp[] = reported.matchUps ?? [];
    const byId = new Map(shownMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
    expect(byId.size).toBe(stored.length);
    for (const matchUp of stored) {
      const shown = defined(byId.get(matchUp.matchUpId), matchUp.matchUpId);
      expect(shown.winningSide, matchUp.matchUpId).toBe(matchUp.winningSide);
      if (matchUp.matchUpStatus) expect(shown.matchUpStatus, matchUp.matchUpId).toBe(matchUp.matchUpStatus);
      // every stored set is there with the values stored; a query may add to what it shows
      const sets = matchUp.score?.sets ?? [];
      expect(shown.score?.sets ?? [], matchUp.matchUpId).toHaveLength(sets.length);
      sets.forEach((set, index) => expect(shown.score?.sets?.[index], matchUp.matchUpId).toMatchObject(set));
      // each is reported with the draw and event it belongs to
      expect(shown.drawId).toBeDefined();
      expect(shown.eventId).toBeDefined();
      expect(shown.structureId).toBeDefined();
    }
    expect(held()).toStrictEqual(record);
  });

  it('sorts every matchUp into one of the groups a schedule or report reads', () => {
    const record = load();
    const groups = engine.tournamentMatchUps();
    expect(groups.error).toBeUndefined();
    const grouped = [
      groups.abandonedMatchUps,
      groups.completedMatchUps,
      groups.upcomingMatchUps,
      groups.pendingMatchUps,
      groups.byeMatchUps,
    ].flatMap((group) => group ?? []);
    const ids = grouped.map((matchUp) => matchUp.matchUpId);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(
      storedMatchUps(record)
        .map((matchUp) => matchUp.matchUpId)
        .sort(),
    );
    expect(held()).toStrictEqual(record);
  });

  it('answers for its participants, with their matchUps, opponents and statistics', () => {
    const record = load();
    const answered = engine.getParticipants({
      withStatistics: true,
      withOpponents: true,
      withMatchUps: true,
      withEvents: true,
      withDraws: true,
    });
    expect(answered.error).toBeUndefined();
    const stored = (record.participants ?? []).map((participant) => participant.participantId);
    expect((answered.participants ?? []).map((participant) => participant.participantId).sort()).toEqual(
      [...stored].sort(),
    );
    expect(held()).toStrictEqual(record);
  });

  it('answers for the tournament, its events and each event’s draws', () => {
    const record = load();
    const info = engine.getTournamentInfo();
    expect(info.error).toBeUndefined();
    expect(info.tournamentInfo?.tournamentId).toBe(record.tournamentId);

    const listed = engine.getEvents();
    expect(listed.error).toBeUndefined();
    expect((listed.events ?? []).map((event) => event.eventId)).toEqual(
      (record.events ?? []).map((event) => event.eventId),
    );

    for (const event of record.events ?? []) {
      const data = engine.getEventData({ eventId: event.eventId });
      expect(data.error, event.eventId).toBeUndefined();
      expect(data.eventData?.eventInfo?.eventId).toBe(event.eventId);
      // every draw that has a structure is shown, with its structures
      const drawn = (event.drawDefinitions ?? []).filter((draw) => draw.structures?.length);
      const shown = data.eventData?.drawsData ?? [];
      expect(shown.map((draw: { drawId: string }) => draw.drawId).sort()).toEqual(
        drawn.map((draw) => draw.drawId).sort(),
      );
      for (const draw of shown) expect(draw.structures?.length, draw.drawId).toBeGreaterThan(0);
    }
    expect(held()).toStrictEqual(record);
  });
});
