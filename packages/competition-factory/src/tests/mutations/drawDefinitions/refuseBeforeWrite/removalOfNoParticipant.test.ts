import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { NO_PARTICIPANT_REMOVED } from '@Constants/errorConditionConstants';
import { WITHDRAW_PARTICIPANT } from '@Constants/positionActionConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  ROUND_ROBIN,
  LUCKY_DRAW,
  ADAPTIVE,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

// A withdrawal needs an entry to withdraw: at a seat holding a BYE or nothing it is refused before it writes, the
// record unchanged and no notice sent. A removal at an empty seat removes nothing: it succeeds and, likewise, writes
// nothing and sends no notice. positionActions does not offer WITHDRAW at a BYE.

let notices: string[] = [];
function listen() {
  notices = [];
  const subscriptions = Object.fromEntries(
    Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
  );
  setSubscriptions({ subscriptions });
}
afterEach(() => setSubscriptions({ subscriptions: {} }));

const recordCopy = () => structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));

// a lucky draw holds at most one BYE, so it is entered one short of its size; the others two short
const LUCKY_TYPES = new Set([LUCKY_DRAW, ADAPTIVE]);

function generate(drawType: string, nonRandom: number) {
  const drawSize = 8;
  const participantsCount = LUCKY_TYPES.has(drawType) ? drawSize - 1 : drawSize - 2;
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize, participantsCount }],
    setState: true,
    nonRandom,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures[0];
  return { drawId, structureId: structure.structureId };
}

function seats(drawId: string, structureId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures.find((candidate) => candidate.structureId === structureId);
  return structure.positionAssignments ?? structure.structures.flatMap((group) => group.positionAssignments);
}

function expectRefusedUnchanged(method: string, params: any) {
  const before = recordCopy();
  listen();
  const result: any = tournamentEngine[method](params);
  expect(result.error).toEqual(NO_PARTICIPANT_REMOVED);
  expect(recordCopy()).toEqual(before);
  expect(notices).toEqual([]);
}

function expectNothingWritten(method: string, params: any) {
  const before = recordCopy();
  listen();
  const result: any = tournamentEngine[method](params);
  expect(result.success).toEqual(true);
  expect(recordCopy()).toEqual(before);
  expect(notices).toEqual([]);
}

describe('LUCKY_DRAW', () => {
  it('refuses a withdrawal at a seat holding a BYE', () => {
    const { drawId, structureId } = generate(LUCKY_DRAW, 3);
    const bye = seats(drawId, structureId).find((seat) => seat.bye);
    expect(bye.drawPosition).toEqual(1);
    expectRefusedUnchanged('withdrawParticipantAtDrawPosition', { drawPosition: 1, structureId, drawId });
  });

  it('refuses a second withdrawal at a seat the first one emptied', () => {
    const { drawId, structureId } = generate(LUCKY_DRAW, 34);
    const result: any = tournamentEngine.withdrawParticipantAtDrawPosition({ drawPosition: 6, structureId, drawId });
    expect(result.success).toEqual(true);
    expectRefusedUnchanged('withdrawParticipantAtDrawPosition', { drawPosition: 6, structureId, drawId });
  });

  it('writes nothing on a second removal at a seat the first one emptied', () => {
    const { drawId, structureId } = generate(LUCKY_DRAW, 7);
    const result: any = tournamentEngine.removeDrawPositionAssignment({ drawPosition: 8, structureId, drawId });
    expect(result.success).toEqual(true);
    expectNothingWritten('removeDrawPositionAssignment', { drawPosition: 8, structureId, drawId });
  });
});

describe.each([
  SINGLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  COMPASS,
  ROUND_ROBIN,
  LUCKY_DRAW,
  ADAPTIVE,
])('%s', (drawType) => {
  it('refuses a withdrawal at a BYE or an empty seat, and writes nothing on a removal at an empty seat', () => {
    const { drawId, structureId } = generate(drawType, 1);

    const bye = seats(drawId, structureId).find((seat) => seat.bye);
    if (bye) {
      expectRefusedUnchanged('withdrawParticipantAtDrawPosition', {
        drawPosition: bye.drawPosition,
        structureId,
        drawId,
      });
      // a BYE is still removable
      const before = recordCopy();
      const removed: any = tournamentEngine.removeDrawPositionAssignment({
        drawPosition: bye.drawPosition,
        structureId,
        drawId,
      });
      expect(removed.success).toEqual(true);
      tournamentEngine.setState(before);
    }

    const { drawPosition } = seats(drawId, structureId).find((seat) => seat.participantId);
    const result: any = tournamentEngine.removeDrawPositionAssignment({ drawPosition, structureId, drawId });
    expect(result.success).toEqual(true);

    expectNothingWritten('removeDrawPositionAssignment', { drawPosition, structureId, drawId });
    expectRefusedUnchanged('withdrawParticipantAtDrawPosition', { drawPosition, structureId, drawId });
  });

  it('does not offer WITHDRAW at a BYE', () => {
    const { drawId, structureId } = generate(drawType, 1);
    for (const seat of seats(drawId, structureId)) {
      const { validActions }: any = tournamentEngine.positionActions({
        drawPosition: seat.drawPosition,
        structureId,
        drawId,
      });
      const offered = validActions.some((action) => action.type === WITHDRAW_PARTICIPANT);
      expect(offered && !!seat.bye).toEqual(false);
    }
  });
});
