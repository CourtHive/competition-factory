import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  MODIFY_SEED_ASSIGNMENTS,
} from '@Constants/topicConstants';

const HELD_TOPICS = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, MODIFY_SEED_ASSIGNMENTS];

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  tournamentEngine.reset();
});

function collect(topics = HELD_TOPICS) {
  const delivered: Record<string, any[]> = {};
  const subscriptions: Record<string, (payloads: any[]) => void> = {};
  for (const topic of topics) {
    delivered[topic] = [];
    subscriptions[topic] = (payloads: any[]) => delivered[topic].push(...payloads);
  }
  setSubscriptions({ subscriptions });
  return delivered;
}

/** the same tournament loaded twice: only the ids named in `rename` differ between the two copies */
function loadTwice(drawProfiles: any[], rename: (first: any) => Record<string, string>) {
  const first: any = mocksEngine.generateTournamentRecord({ drawProfiles }).tournamentRecord;
  let serialized = JSON.stringify(first);
  for (const [from, to] of Object.entries(rename(first))) serialized = serialized.replaceAll(from, to);
  const second = JSON.parse(serialized);
  tournamentEngine.setState([first, second]);
  return { first, second };
}

/** in each tournament: swap the first two positions of the shared structure, then score the shared matchUp */
function swapAndScore(tournamentIds: string[], drawId: string, structureId: string, matchUpId: string) {
  return tournamentIds.flatMap((tournamentId) => [
    {
      method: 'swapDrawPositionAssignments',
      params: { drawPositions: [1, 2], structureId, tournamentId, drawId },
    },
    { method: 'setMatchUpStatus', params: { outcome: { winningSide: 1 }, tournamentId, matchUpId, drawId } },
  ]);
}

const SECOND_TOURNAMENT = 'second-tournament';
const SECOND_EVENT = 'second-event';
const SECOND_DRAW = 'second-draw';

describe('notices for entities two loaded tournaments share', () => {
  it('delivers each tournament its matchUp notice when only the matchUp ids are shared', () => {
    const { first, second } = loadTwice([{ drawSize: 4 }], (record) => ({
      [record.tournamentId]: SECOND_TOURNAMENT,
      [record.events[0].eventId]: SECOND_EVENT,
      [record.events[0].drawDefinitions[0].drawId]: SECOND_DRAW,
    }));
    const drawId = first.events[0].drawDefinitions[0].drawId;
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ tournamentId: first.tournamentId });
    const { matchUpId } = matchUps.find((m: any) => m.roundNumber === 1);

    const delivered = collect([MODIFY_MATCHUP]);
    const outcome = { winningSide: 1 };
    const result: any = tournamentEngine.executionQueue([
      { method: 'setMatchUpStatus', params: { tournamentId: first.tournamentId, drawId, matchUpId, outcome } },
      {
        method: 'setMatchUpStatus',
        params: { tournamentId: second.tournamentId, drawId: SECOND_DRAW, matchUpId, outcome },
      },
    ]);
    expect(result.success).toEqual(true);

    const notices = delivered[MODIFY_MATCHUP].filter((payload) => payload.matchUp?.matchUpId === matchUpId);
    expect(notices.map((payload) => payload.tournamentId).sort()).toEqual(
      [first.tournamentId, second.tournamentId].sort(),
    );
  });

  it('delivers each tournament its draw, matchUp and assignment notices when the draw ids are shared', () => {
    const { first, second } = loadTwice([{ drawSize: 4 }], (record) => ({
      [record.tournamentId]: SECOND_TOURNAMENT,
      [record.events[0].eventId]: SECOND_EVENT,
    }));
    const drawId = first.events[0].drawDefinitions[0].drawId;
    const { structureId } = first.events[0].drawDefinitions[0].structures[0];
    const tournamentIds = [first.tournamentId, second.tournamentId].sort();

    const { matchUpId } = first.events[0].drawDefinitions[0].structures[0].matchUps[0];

    const delivered = collect();
    const result: any = tournamentEngine.executionQueue(swapAndScore(tournamentIds, drawId, structureId, matchUpId));
    expect(result.success).toEqual(true);

    const owners = (topic: string) => delivered[topic].map((payload) => payload.tournamentId).sort();
    expect(owners(MODIFY_POSITION_ASSIGNMENTS)).toEqual(tournamentIds);
    expect(owners(MODIFY_DRAW_DEFINITION)).toEqual(tournamentIds);
    const scored = delivered[MODIFY_MATCHUP].filter((payload) => payload.matchUp.matchUpId === matchUpId);
    expect(scored.map((payload) => payload.tournamentId).sort()).toEqual(tournamentIds);
  });

  it('delivers each tournament its seed notice when the draw and structure ids are shared', () => {
    const { first, second } = loadTwice([{ drawSize: 8, drawType: ROUND_ROBIN }], (record) => ({
      [record.tournamentId]: SECOND_TOURNAMENT,
      [record.events[0].eventId]: SECOND_EVENT,
    }));
    const drawId = first.events[0].drawDefinitions[0].drawId;
    const [group] = first.events[0].drawDefinitions[0].structures[0].structures;
    const participantId = group.positionAssignments.find((assignment: any) => assignment.participantId).participantId;

    const delivered = collect([MODIFY_SEED_ASSIGNMENTS]);
    const result: any = tournamentEngine.executionQueue(
      [first, second].map(({ tournamentId }) => ({
        method: 'modifySeedAssignment',
        params: { participantId, structureId: group.structureId, seedValue: 1, tournamentId, drawId },
      })),
    );
    expect(result.success).toEqual(true);

    expect(delivered[MODIFY_SEED_ASSIGNMENTS].map((payload) => payload.tournamentId).sort()).toEqual(
      [first.tournamentId, second.tournamentId].sort(),
    );
  });

  it("deleting one tournament's draw keeps the other tournament's queued notices for the same ids", () => {
    const { first, second } = loadTwice([{ drawSize: 4 }], (record) => ({
      [record.tournamentId]: SECOND_TOURNAMENT,
      [record.events[0].eventId]: SECOND_EVENT,
    }));
    const drawId = first.events[0].drawDefinitions[0].drawId;
    const { structureId } = first.events[0].drawDefinitions[0].structures[0];

    const { matchUpId } = first.events[0].drawDefinitions[0].structures[0].matchUps[0];

    const delivered = collect();
    const result: any = tournamentEngine.executionQueue([
      ...swapAndScore([first.tournamentId, second.tournamentId], drawId, structureId, matchUpId),
      {
        method: 'deleteDrawDefinitions',
        params: { drawIds: [drawId], tournamentId: first.tournamentId, force: true },
      },
    ]);
    expect(result.success).toEqual(true);

    for (const topic of [MODIFY_POSITION_ASSIGNMENTS, MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP]) {
      const owners = new Set(delivered[topic].map((payload) => payload.tournamentId));
      expect([topic, [...owners]]).toEqual([topic, [second.tournamentId]]);
    }
  });
});

describe('every notice for a held entity names its tournament', () => {
  it('generate, position, score, swap, seed, remove a structure and delete a draw', () => {
    const {
      tournamentRecord: { tournamentId },
      drawIds: [unpositionedDrawId, consolationDrawId, roundRobinDrawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { drawSize: 8, automated: false },
        { drawSize: 16, drawType: FIRST_MATCH_LOSER_CONSOLATION },
        { drawSize: 8, drawType: ROUND_ROBIN },
      ],
      eventProfiles: [{ drawProfiles: [{ drawSize: 8 }] }],
      setState: true,
    });
    const delivered = collect();
    const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;
    const expectSuccess = (result: any) => expect(result.success).toEqual(true);

    // generate and attach a draw to the event that has one already
    const { event } = tournamentEngine.getEvent({ drawId: unpositionedDrawId });
    const generated: any = tournamentEngine.generateDrawDefinition({ eventId: event.eventId, drawSize: 8 });
    expectSuccess(generated);
    expectSuccess(tournamentEngine.addDrawDefinition({ eventId: event.eventId, ...generated }));

    // position, then swap, then score
    const unpositioned = drawOf(unpositionedDrawId).structures[0].structureId;
    expectSuccess(tournamentEngine.automatedPositioning({ drawId: unpositionedDrawId, structureId: unpositioned }));
    expectSuccess(
      tournamentEngine.swapDrawPositionAssignments({
        drawId: unpositionedDrawId,
        structureId: unpositioned,
        drawPositions: [1, 2],
      }),
    );
    const { matchUps } = tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { drawIds: [unpositionedDrawId], roundNumbers: [1] },
    });
    for (const { matchUpId } of matchUps.slice(0, 2)) {
      expectSuccess(
        tournamentEngine.setMatchUpStatus({ drawId: unpositionedDrawId, matchUpId, outcome: { winningSide: 1 } }),
      );
    }

    // seed a round robin group
    const [group] = drawOf(roundRobinDrawId).structures[0].structures;
    const participantId = group.positionAssignments.find((assignment: any) => assignment.participantId).participantId;
    expectSuccess(
      tournamentEngine.modifySeedAssignment({
        structureId: group.structureId,
        drawId: roundRobinDrawId,
        seedValue: 1,
        participantId,
      }),
    );

    // remove a structure, then delete a draw
    const consolation = drawOf(consolationDrawId).structures.find((structure: any) => structure.stage === CONSOLATION);
    expectSuccess(
      tournamentEngine.removeStructure({ drawId: consolationDrawId, structureId: consolation.structureId }),
    );
    expectSuccess(tournamentEngine.deleteDrawDefinitions({ drawIds: [generated.drawDefinition.drawId], force: true }));

    for (const topic of HELD_TOPICS) expect([topic, delivered[topic].length > 0]).toEqual([topic, true]);
    for (const topic of HELD_TOPICS) {
      const unnamed = delivered[topic].filter((payload) => payload.tournamentId !== tournamentId);
      expect([topic, unnamed.length]).toEqual([topic, 0]);
    }
  });
});
