import { setSubscriptions } from '@Global/state/globalState';
import { tournamentEngine } from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and types
import { INVALID_DRAW_POSITION, PARTICIPANT_NOT_FOUND } from '@Constants/errorConditionConstants';
import { PAGE_PLAYOFF, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A position writer that refuses writes nothing and announces nothing. Found by randomized testing:
 * - a round robin GROUP's structureId reached the elimination path, which wrote the seat and then refused
 *   (ERR_NOT_FOUND_STRUCTURE) with the write left in the record;
 * - a participantId the tournament does not have (never added, or deleted) was written into a seat, with notices.
 * A tournament participant with no entry in the event or the draw is still placed, as in 7.x: whether to refuse it is
 * an open contract decision, pinned below so that any change to it is explicit.
 */

const UNKNOWN = 'no-such-participant';

type Drawn = {
  drawId: string;
  containerId: string;
  groupIds: string[];
  structureId: string;
  drawPosition: number;
  unenteredId: string;
  deletedId: string;
};

function generate(drawType: string, drawSize: number) {
  tournamentEngine.reset();
  const { drawIds } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: drawSize + 4 },
    drawProfiles: [{ drawType, drawSize }],
    nonRandom: 1,
    setState: true,
  });
  const drawId = drawIds[0];
  const { drawDefinition, event }: any = tournamentEngine.getEvent({ drawId });
  const entered = new Set(event.entries.map(({ participantId }) => participantId));
  const { participants }: any = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: [INDIVIDUAL] },
  });
  const unentered = participants
    .filter(({ participantId }) => !entered.has(participantId))
    .map(({ participantId }) => participantId);
  expect(unentered.length).toBeGreaterThanOrEqual(2);

  // a participant who WAS in the tournament and was deleted from it
  const [unenteredId, deletedId] = unentered;
  const deleted: any = tournamentEngine.deleteParticipants({ participantIds: [deletedId] });
  expect(deleted.success).toEqual(true);

  return { drawId, drawDefinition, unenteredId, deletedId };
}

/** ROUND_ROBIN of 8: two groups; drawPosition 5 is occupied and is a seat of the second group */
function roundRobin(): Drawn {
  const { drawId, drawDefinition, unenteredId, deletedId } = generate(ROUND_ROBIN, 8);
  const container = drawDefinition.structures[0];
  const groupIds = container.structures.map(({ structureId }) => structureId);
  const group = container.structures.find(({ positionAssignments }) =>
    positionAssignments.some(({ drawPosition, participantId }) => drawPosition === 5 && participantId),
  );
  expect(group.structureId).toEqual(groupIds[1]);
  return {
    containerId: container.structureId,
    structureId: group.structureId,
    drawPosition: 5,
    unenteredId,
    deletedId,
    groupIds,
    drawId,
  };
}

/** PAGE_PLAYOFF of 4: drawPosition 1 of the second structure is occupied */
function pagePlayoff(): Drawn {
  const { drawId, drawDefinition, unenteredId, deletedId } = generate(PAGE_PLAYOFF, 4);
  const structure = drawDefinition.structures[1];
  expect(structure.positionAssignments.find(({ drawPosition }) => drawPosition === 1).participantId).toBeDefined();
  return {
    containerId: structure.structureId,
    structureId: structure.structureId,
    drawPosition: 1,
    groupIds: [],
    unenteredId,
    deletedId,
    drawId,
  };
}

const record = () => structuredClone(tournamentEngine.getState().tournamentRecords);

/** a call's result, the notices it published and the record before and after it */
function observe(run: () => any) {
  const notices: Record<string, number> = {};
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => (notices[topic] = (notices[topic] ?? 0) + payloads.length),
      ]),
    ),
  });
  const before = record();
  const result = run();
  const after = record();
  setSubscriptions({ subscriptions: {} });
  return { result, notices, before, after };
}

function expectRefused(observed: ReturnType<typeof observe>, error: { code: string }) {
  expect(observed.result.error?.code).toEqual(error.code);
  expect(observed.result.success).toBeUndefined();
  expect(observed.notices).toEqual({});
  expect(observed.after).toEqual(observed.before);
}

// each position writer that brings a participant into a seat
type Writer = (drawn: Drawn, structureId: string, participantId: string) => any;
const writers: [string, Writer][] = [
  [
    'assignDrawPosition',
    ({ drawId, drawPosition }, structureId, participantId) =>
      tournamentEngine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }),
  ],
  [
    'alternateDrawPositionAssignment',
    ({ drawId, drawPosition }, structureId, alternateParticipantId) =>
      tournamentEngine.alternateDrawPositionAssignment({ drawId, structureId, drawPosition, alternateParticipantId }),
  ],
  [
    'luckyLoserDrawPositionAssignment',
    ({ drawId, drawPosition }, structureId, luckyLoserParticipantId) =>
      tournamentEngine.luckyLoserDrawPositionAssignment({ drawId, structureId, drawPosition, luckyLoserParticipantId }),
  ],
  [
    'qualifierDrawPositionAssignment',
    ({ drawId, drawPosition }, structureId, qualifyingParticipantId) =>
      tournamentEngine.qualifierDrawPositionAssignment({ drawId, structureId, drawPosition, qualifyingParticipantId }),
  ],
];

// each draw and the structureId the writer is handed
type Target = [string, () => Drawn, (drawn: Drawn) => string];
const targets: Target[] = [
  ['PAGE_PLAYOFF second structure', pagePlayoff, ({ structureId }) => structureId],
  ['ROUND_ROBIN container', roundRobin, ({ containerId }) => containerId],
  ['ROUND_ROBIN group', roundRobin, ({ structureId }) => structureId],
];

// each participant the tournament does not have, and the refusal
const absent: [string, (drawn: Drawn) => string, { code: string }][] = [
  ['unknown', () => UNKNOWN, PARTICIPANT_NOT_FOUND],
  ['deleted', ({ deletedId }) => deletedId, PARTICIPANT_NOT_FOUND],
];

describe('a participant the tournament does not have is refused, writing nothing', () => {
  const rows = writers.flatMap(([writer, write]) =>
    targets.flatMap(([target, draw, structureIdOf]) =>
      absent.map(([kind, participantOf, error]) => ({
        structureIdOf,
        participantOf,
        target,
        writer,
        write,
        error,
        draw,
        kind,
      })),
    ),
  );
  it.each(rows)('$writer: $kind participant, $target', ({ write, draw, structureIdOf, participantOf, error }) => {
    const drawn = draw();
    const observed = observe(() => write(drawn, structureIdOf(drawn), participantOf(drawn)));
    expectRefused(observed, error);
  });

  it('setPositionAssignments: a set naming a participant the tournament does not have', () => {
    const drawn = pagePlayoff();
    const { drawDefinition }: any = tournamentEngine.getEvent({ drawId: drawn.drawId });
    const structure = drawDefinition.structures.find(({ structureId }) => structureId === drawn.structureId);
    const positionAssignments = structure.positionAssignments.map((assignment) =>
      assignment.drawPosition === drawn.drawPosition ? { ...assignment, participantId: UNKNOWN } : assignment,
    );
    const observed = observe(() =>
      tournamentEngine.setPositionAssignments({
        structurePositionAssignments: [{ structureId: drawn.structureId, positionAssignments }],
        drawId: drawn.drawId,
      }),
    );
    expectRefused(observed, PARTICIPANT_NOT_FOUND);
  });
});

describe('a tournament participant with no entry in the event or the draw is placed, as in 7.x', () => {
  const rows = writers.flatMap(([writer, write]) =>
    targets.map(([target, draw, structureIdOf]) => ({ writer, write, target, draw, structureIdOf })),
  );
  it.each(rows)('$writer: unentered participant, $target', ({ write, draw, structureIdOf }) => {
    const drawn = draw();
    const result = write(drawn, structureIdOf(drawn), drawn.unenteredId);
    expect(result.success).toEqual(true);
    const { drawDefinition }: any = tournamentEngine.getEvent({ drawId: drawn.drawId });
    const seats = [...drawDefinition.structures, ...(drawDefinition.structures[0].structures ?? [])].flatMap(
      ({ positionAssignments }) => positionAssignments ?? [],
    );
    const seat = seats.find(({ participantId }) => participantId === drawn.unenteredId);
    expect(seat?.drawPosition).toEqual(drawn.drawPosition);
  });
});

describe('a round robin group structureId is placed through its container', () => {
  /** the second group's seats and the participants its matchUps hold, in a form comparable across runs */
  function secondGroup(drawId: string) {
    const { drawDefinition }: any = tournamentEngine.getEvent({ drawId });
    const group = drawDefinition.structures[0].structures[1];
    const sides = group.matchUps
      .map(({ drawPositions, matchUpStatus }) => ({ drawPositions, matchUpStatus }))
      .sort((a, b) => a.drawPositions.join().localeCompare(b.drawPositions.join()));
    return { positionAssignments: group.positionAssignments, sides };
  }

  /** drawPosition 5 emptied, so its participant can be placed again; returns that participant */
  function emptied(drawn: Drawn) {
    const removed: any = tournamentEngine.removeDrawPositionAssignment({
      structureId: drawn.containerId,
      drawPosition: drawn.drawPosition,
      drawId: drawn.drawId,
    });
    expect(removed.success).toEqual(true);
    return removed.participantId ?? removed.context?.removedParticipantId;
  }

  it.each(writers.filter(([writer]) => writer === 'assignDrawPosition'))(
    '%s: the group and the container place the same participant identically',
    (_writer, write) => {
      const placements = ['group', 'container'].map((via) => {
        const drawn = roundRobin();
        const { drawDefinition }: any = tournamentEngine.getEvent({ drawId: drawn.drawId });
        const occupant = drawDefinition.structures[0].structures[1].positionAssignments.find(
          ({ drawPosition }) => drawPosition === drawn.drawPosition,
        ).participantId;
        emptied(drawn);
        const structureId = via === 'group' ? drawn.structureId : drawn.containerId;
        const result = write(drawn, structureId, occupant);
        expect(result.success).toEqual(true);
        return secondGroup(drawn.drawId);
      });
      expect(placements[0]).toEqual(placements[1]);
      expect(
        placements[0].positionAssignments.find(({ drawPosition }) => drawPosition === 5).participantId,
      ).toBeDefined();
    },
  );

  it('a participant seated in ANOTHER group is refused through a group structureId, writing nothing', () => {
    const drawn = roundRobin();
    const { drawDefinition }: any = tournamentEngine.getEvent({ drawId: drawn.drawId });
    const firstGroupOccupant = drawDefinition.structures[0].structures[0].positionAssignments[0].participantId;
    const observed = observe(() =>
      tournamentEngine.assignDrawPosition({
        participantId: firstGroupOccupant,
        drawPosition: drawn.drawPosition,
        structureId: drawn.structureId,
        drawId: drawn.drawId,
      }),
    );
    expect(observed.result.error?.code).toEqual('ERR_EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT');
    expect(observed.notices).toEqual({});
    expect(observed.after).toEqual(observed.before);
  });

  it.each(writers)('%s: a drawPosition of another group is refused through a group structureId', (_writer, write) => {
    const drawn = roundRobin();
    // an entered participant with no seat: drawPosition 5's, once it is emptied
    const participantId = emptied(drawn);
    expect(participantId).toBeDefined();
    // drawPosition 1 is a seat of the FIRST group, asked through the SECOND group's structureId
    const observed = observe(() => write({ ...drawn, drawPosition: 1 }, drawn.groupIds[1], participantId));
    expectRefused(observed, INVALID_DRAW_POSITION);
  });
});
