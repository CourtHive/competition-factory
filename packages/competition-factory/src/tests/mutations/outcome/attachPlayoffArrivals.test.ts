import { decideTeamByLines } from '@Tests/testHarness/teamByLines';
import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import { orderedAssignments } from '@Tests/testHarness/outcome/standingOutcomes';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as scores from '@Mutate/matchUps/score/modifyMatchUpScore';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, stored } from './clearRecord';

// constants and types
import { ADD_MATCHUPS, MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import type { MatchUp } from '@Types/tournamentTypes';

const drawId = 'playoff-arrivals';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function resultFields(match: MatchUp) {
  const { winnerMatchUpId, loserMatchUpId, finishingPositionRange, updatedAt, ...rest } = match;
  return structuredClone(rest);
}

it.each([SINGLES, DOUBLES, TEAM])(
  'attaches a playoff to standing %s results without scoring the source again',
  (eventType) => {
    setClock('2026-09-15T00:00:00.000Z');
    const drawProfiles = [{ eventType, drawSize: 8, drawId }];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 71, setState: true }).success).toBe(true);
    if (eventType === TEAM) attachTeamLineUps(drawId);
    const empty = structuredClone(storedRecord());
    const source = draw().structures![0];
    const ids = matchUpsOf(source)!
      .filter((m) => m.roundNumber === 1)
      .map((m) => m.matchUpId);
    expect(ids).toHaveLength(4);
    const enter = () => {
      for (const [index, matchUpId] of ids.entries()) {
        const outcome = { winningSide: index % 2 ? 1 : 2 };
        if (eventType === TEAM) decideTeamByLines({ drawId, matchUpId, ...outcome });
        else expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
      }
    };
    const attach = () => {
      const result = engine.addPlayoffStructures({ drawId, structureId: source.structureId, roundNumbers: [1] });
      expect(result.success).toBe(true);
      expect(result.addedStructureIds).toEqual(
        draw()
          .structures!.slice(1)
          .map((s) => s.structureId),
      );
    };
    const seats = () =>
      draw()
        .structures!.slice(1)
        .map((s) => ({
          positions: positionAssignmentsOf(s),
          matches: matchUpsOf(s)!.map(
            ({ drawPositions, matchUpStatus, winningSide, score, sideExitProvenance, sides }) => ({
              drawPositions,
              matchUpStatus,
              winningSide,
              score,
              sideExitProvenance,
              sides,
            }),
          ),
        }));

    enter();
    const before = ids.map((id) => resultFields(stored(id)));
    const added: string[] = [];
    const changed: string[] = [];
    const updated = vi.fn();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [ADD_MATCHUPS]: (batch: { matchUps: MatchUp[] }[]) =>
          batch.forEach(({ matchUps }) => added.push(...matchUps.map((m) => m.matchUpId))),
        [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
          batch.forEach(({ matchUp }) => changed.push(matchUp.matchUpId)),
        [MODIFY_DRAW_DEFINITION]: updated,
      },
    });
    const writes = vi.spyOn(scores, 'modifyMatchUpScore');
    setClock('2026-09-16T00:00:00.000Z');
    attach();
    expect.soft(writes.mock.calls.length).toBe(0);
    writes.mockRestore();
    expect(ids.map((id) => resultFields(stored(id)))).toStrictEqual(before);
    const playoffMatches = draw()
      .structures!.slice(1)
      .flatMap((s) => matchUpsOf(s)!);
    expect(added.sort()).toEqual(
      playoffMatches
        .flatMap((m) => [m, ...(m.tieMatchUps ?? [])])
        .map((m) => m.matchUpId)
        .sort(),
    );
    expect(changed).toEqual(expect.arrayContaining(ids));
    expect(updated).toHaveBeenCalled();
    const found = structuredClone(seats());
    expect(found[0].positions?.filter((p) => p.participantId)).toHaveLength(4);

    setSubscriptions({ subscriptions: {} });
    expect(engine.setState(empty).success).toBe(true);
    attach();
    enter();
    expect(orderedAssignments(found)).toStrictEqual(orderedAssignments(seats()));
  },
);
