import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, MAIN } from '@Constants/drawDefinitionConstants';
import { LOSER_DUE, PARTICIPANT_DUE } from '@Query/drawDefinition/positionActionRefusal';
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A BYE OR A PARTICIPANT PLACED BY `setPositionAssignments` ON A SEAT A PENDING MATCHUP STILL OWES IS REFUSED, as the
 * direct path refuses it. Found by randomized testing.
 *
 * `assignDrawPositionBye` and `assignDrawPosition` refuse a placement on a seat that a matchUp not yet decided still
 * owes its loser or winner, where the arrival would then find no open seat (`reservedSeatRefusal`), and
 * `assignDrawPosition` refuses a participant still playing in a linked structure (`dueParticipantRefusal`): both with
 * CONTRADICTORY_POSITION_ACTION, `context.reservedFor` naming the matchUps. `setPositionAssignments` accepted the same
 * placements. They are now refused with the same context, before anything is written: the record is unchanged and no
 * notices are sent. A payload that places nothing on a reserved seat, such as a fresh draw's positioning computed
 * apart, is accepted as before.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'reserved-seat';
const TOPICS = Object.values(topicConstants);

const record = () => structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
const structureOf = (structureName: string) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find((structure) => structure.structureName === structureName);

function issues(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const { inconsistencies = [] } = tournamentEngine.getDrawInconsistencies({ drawId }) as any;
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  return [
    ...inconsistencies.map((issue: any) => `${issue.issueType}|${issue.matchUpId ?? issue.structureId}`),
    ...(violations.length ? [describeViolations(violations)] : []),
  ];
}

/** the payload for one structure: its seats as recorded, with `changes` applied by drawPosition */
function payload(structureName: string, changes: Record<number, any> = {}) {
  const structure = structureOf(structureName);
  const positionAssignments = structure.positionAssignments.map((seat) => {
    const change = changes[seat.drawPosition];
    return change ? { drawPosition: seat.drawPosition, ...change } : { ...seat };
  });
  return { structureId: structure.structureId, positionAssignments };
}

function refusedUnchanged(structurePositionAssignments: any[]) {
  const before = record();
  const notices: string[] = [];
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
  const result: any = tournamentEngine.setPositionAssignments({ structurePositionAssignments, drawId });
  setSubscriptions({ subscriptions: {} });
  expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
  expect(record()).toEqual(before);
  expect(notices).toEqual([]);
  expect(issues()).toEqual([]);
  return result;
}

describe('DOUBLE_ELIMINATION: Backdraw 1 is owed the Main final loser', () => {
  /**
   * DOUBLE_ELIMINATION 4/3: Main 2 and Backdraw 2 are BYEs. Main 1|2 is played: its loser goes through the BYE to the
   * Backdraw final, whose other seat, Backdraw 1, waits for the loser of the Main final.
   */
  function draw() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 4, participantsCount: 3, drawId }],
      nonRandom: 1,
      setState: true,
    });
    const { matchUpId } = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.find(
        (matchUp) => matchUp.structureName === 'Main' && matchUp.roundNumber === 1 && matchUp.roundPosition === 2,
      );
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    expect(tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId }).error).toBeUndefined();
    expect(issues()).toEqual([]);
  }

  /** what the direct path says of the same placement, writing nothing */
  function directRefusal(method: 'assignDrawPositionBye' | 'assignDrawPosition', params: any) {
    const before = record();
    const result: any = tournamentEngine[method]({
      structureId: structureOf('Backdraw').structureId,
      drawId,
      ...params,
    });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(record()).toEqual(before);
    return result.context.reservedFor;
  }

  const mainFinal = () =>
    tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.find((matchUp) => matchUp.structureName === 'Main' && matchUp.roundNumber === 2);
  const mainParticipant = () =>
    structureOf('Main').positionAssignments.find((seat) => seat.drawPosition === 1).participantId;

  it('a BYE there is refused with the context the direct path gives, writing nothing', () => {
    draw();
    const reservedFor = directRefusal('assignDrawPositionBye', { drawPosition: 1 });
    expect(reservedFor).toEqual([expect.objectContaining({ reason: LOSER_DUE, matchUpId: mainFinal().matchUpId })]);

    const result = refusedUnchanged([payload('Backdraw', { 1: { bye: true } })]);
    expect(result.context.reservedFor).toEqual(reservedFor);
  });

  it('a BYE there, in a batch whose other structure is valid, writes nothing', () => {
    draw();
    const reservedFor = directRefusal('assignDrawPositionBye', { drawPosition: 1 });
    const result = refusedUnchanged([payload('Main'), payload('Backdraw', { 1: { bye: true } })]);
    expect(result.context.reservedFor).toEqual(reservedFor);
  });

  it('a participant there is refused with the context the direct path gives, writing nothing', () => {
    draw();
    const participantId = mainParticipant();
    const reservedFor = directRefusal('assignDrawPosition', { drawPosition: 1, participantId });
    expect(reservedFor).toEqual([expect.objectContaining({ reason: LOSER_DUE, matchUpId: mainFinal().matchUpId })]);

    const result = refusedUnchanged([payload('Backdraw', { 1: { participantId } })]);
    expect(result.context.reservedFor).toEqual(reservedFor);
  });

  it('a participant still playing in the Main, placed on a Backdraw seat nobody owes, is refused as the direct path refuses them', () => {
    draw();
    // Backdraw 2 is a BYE: Main 1|1, its feeder, was a BYE, so nobody owes it; the Main 1 participant waits in the Main final
    const participantId = mainParticipant();
    const reservedFor = directRefusal('assignDrawPosition', { drawPosition: 2, participantId });
    expect(reservedFor).toEqual([
      expect.objectContaining({ reason: PARTICIPANT_DUE, matchUpId: mainFinal().matchUpId, participantId }),
    ]);

    const result = refusedUnchanged([payload('Backdraw', { 2: { participantId } })]);
    expect(result.context.reservedFor).toEqual(reservedFor);
  });

  it('a participant there, in a batch whose other structure is valid, writes nothing', () => {
    draw();
    const participantId = mainParticipant();
    const reservedFor = directRefusal('assignDrawPosition', { drawPosition: 1, participantId });
    const result = refusedUnchanged([payload('Main'), payload('Backdraw', { 1: { participantId } })]);
    expect(result.context.reservedFor).toEqual(reservedFor);
  });
});

describe('a fresh draw positioned by a payload computed apart is accepted', () => {
  it.each([
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 5 },
    { drawType: DOUBLE_ELIMINATION, drawSize: 16, participantsCount: 11 },
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 12 },
  ])('$drawType $drawSize/$participantsCount', ({ drawType, drawSize, participantsCount }) => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize, participantsCount, drawId, automated: false }],
      nonRandom: 1,
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const main = drawDefinition.structures.find(
      (structure) => structure.stage === MAIN && structure.stageSequence === 1,
    );
    const positioned: any = tournamentEngine.automatedPositioning({
      structureId: main.structureId,
      applyPositioning: false,
      drawId,
    });
    expect(positioned.error).toBeUndefined();
    expect(positioned.positionAssignments.some((assignment) => assignment.bye)).toEqual(true);

    // every structure in one payload: the Main as positioned apart, the others as they stand
    const others = drawDefinition.structures
      .filter((structure) => structure.structureId !== main.structureId && structure.positionAssignments)
      .map((structure) => ({ structureId: structure.structureId, positionAssignments: structure.positionAssignments }));
    const result: any = tournamentEngine.setPositionAssignments({
      structurePositionAssignments: [
        { structureId: main.structureId, positionAssignments: positioned.positionAssignments },
        ...others,
      ],
      drawId,
    });
    expect(result.error).toBeUndefined();
    expect(issues()).toEqual([]);
  });
});
