import { getInvariantViolations, describeViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { MISSING_PARTICIPANT_ID } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A PARTICIPANT PLACEMENT NAMES ITS PARTICIPANT, WHATEVER THE SEAT HOLDS.
 *
 * `positionActions` offers QUALIFIER at a BYE seat of a QUALIFYING + MAIN draw with a payload that names no
 * participant: the caller picks one from `qualifyingParticipantIds`. Called as offered, with no
 * `qualifyingParticipantId`, `qualifierDrawPositionAssignment` succeeded at a BYE seat: the BYE was cleared, no
 * qualifier was placed, and the second-round matchUp lost the drawPosition the BYE had sent it (found by randomized
 * testing). The same holds at a seat reserved for a qualifier, which the blank call rewrote. A placement with no
 * participant is now refused, wherever it is asked, before anything is written: the record stays as it was and no
 * notices are sent. The other participant placements are held to the same refusal.
 */

const DRAW_ID = 'd';

let notices: string[] = [];
afterEach(() => setSubscriptions({ subscriptions: {} }));

const recordCopy = () => structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
const mainStructure = () =>
  tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition.structures.find((s: any) => s.stage === MAIN);
const assignmentAt = (drawPosition: number) =>
  mainStructure().positionAssignments.find((a: any) => a.drawPosition === drawPosition);

function expectClean() {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: DRAW_ID });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId: DRAW_ID, inContext: true });
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  expect(violations, describeViolations(violations)).toEqual([]);
  expect(getDrawInconsistencies({ drawDefinition }).inconsistencies ?? []).toEqual([]);
}

// a 16 draw fed two qualifiers, with two BYEs; qualifying is played out so qualifiers are offered
function setUp() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [
          {
            structureProfiles: [
              { stageSequence: 1, drawSize: 8, qualifyingPositions: 2, drawType: SINGLE_ELIMINATION },
            ],
          },
        ],
        participantsCount: 12,
        drawId: DRAW_ID,
        drawSize: 16,
      },
    ],
    nonRandom: 20261204,
    setState: true,
  });
  const qualifying = tournamentEngine
    .getEvent({ drawId: DRAW_ID })
    .drawDefinition.structures.find((s: any) => s.stage === QUALIFYING);
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
  for (let roundNumber = 1; roundNumber <= 3; roundNumber++) {
    const matchUps = tournamentEngine
      .allDrawMatchUps({ drawId: DRAW_ID, inContext: true })
      .matchUps.filter(
        (m: any) => m.structureId === qualifying.structureId && m.roundNumber === roundNumber && !m.winningSide,
      );
    for (const matchUp of matchUps) {
      const result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, outcome, drawId: DRAW_ID });
      expect(result.success).toEqual(true);
    }
  }

  const { structureId, positionAssignments } = mainStructure();
  const byeSeat = positionAssignments.find((a: any) => a.bye).drawPosition;
  const qualifierSeat = positionAssignments.find((a: any) => a.qualifier && !a.participantId).drawPosition;
  expectClean();
  return { structureId, byeSeat, qualifierSeat };
}

function offered(structureId: string, drawPosition: number, type: string) {
  const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition });
  const action = validActions.find((a: any) => a.type === type);
  expect(action, type).toBeDefined();
  return action;
}

const PLACEMENTS = [
  'qualifierDrawPositionAssignment',
  'alternateDrawPositionAssignment',
  'luckyLoserDrawPositionAssignment',
  'assignDrawPosition',
];

describe('a placement that names no participant is refused, writing nothing and sending no notices', () => {
  const seats: [string, (seats: ReturnType<typeof setUp>) => number][] = [
    ['a BYE seat', ({ byeSeat }) => byeSeat],
    ['a seat reserved for a qualifier', ({ qualifierSeat }) => qualifierSeat],
  ];
  const rows = PLACEMENTS.flatMap((method) => seats.map(([seat, seatOf]) => ({ method, seat, seatOf })));

  it.each(rows)('$method at $seat', ({ method, seatOf }) => {
    const set = setUp();
    const drawPosition = seatOf(set);
    const seatBefore = structuredClone(assignmentAt(drawPosition));
    const before = recordCopy();

    notices = [];
    const subscriptions = Object.fromEntries(
      Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
    );
    setSubscriptions({ subscriptions });

    const result: any = (tournamentEngine as any)[method]({
      drawId: DRAW_ID,
      structureId: set.structureId,
      drawPosition,
    });
    expect(result.error).toEqual(MISSING_PARTICIPANT_ID);
    expect(recordCopy()).toEqual(before);
    expect(notices).toEqual([]);
    expect(assignmentAt(drawPosition)).toEqual(seatBefore);
    expectClean();
  });

  it('the QUALIFIER action offered at a BYE seat, called with its own payload, is refused', () => {
    const { structureId, byeSeat } = setUp();
    const action = offered(structureId, byeSeat, 'QUALIFIER');
    expect(action.payload.qualifyingParticipantId).toBeUndefined();
    expect(action.qualifyingParticipantIds.length).toBeGreaterThan(0);

    const before = recordCopy();
    const result: any = tournamentEngine.qualifierDrawPositionAssignment(structuredClone(action.payload));
    expect(result.error).toEqual(MISSING_PARTICIPANT_ID);
    expect(recordCopy()).toEqual(before);
    expectClean();
  });
});

describe('a participant chosen from the offered candidates is placed', () => {
  const chosen: [string, string, string][] = [
    ['QUALIFIER', 'qualifyingParticipantId', 'qualifyingParticipantIds'],
    ['ALTERNATE', 'alternateParticipantId', 'availableAlternatesParticipantIds'],
    ['LUCKY', 'luckyLoserParticipantId', 'availableLuckyLoserParticipantIds'],
  ];

  it.each(chosen)('%s at a BYE seat', (type, attribute, candidates) => {
    const { structureId, byeSeat } = setUp();
    const action = offered(structureId, byeSeat, type);
    const participantId = action[candidates]?.[0];
    expect(participantId).toBeDefined();

    const result: any = tournamentEngine[action.method]({ ...action.payload, [attribute]: participantId });
    expect(result.success).toEqual(true);
    expect(assignmentAt(byeSeat).participantId).toEqual(participantId);
    expect(assignmentAt(byeSeat).bye).toBeFalsy();
    expectClean();
  });

  it('QUALIFIER at a seat reserved for a qualifier keeps the qualifier flag', () => {
    const { structureId, qualifierSeat } = setUp();
    const action = offered(structureId, qualifierSeat, 'QUALIFIER');
    const qualifyingParticipantId = action.qualifyingParticipantIds[0];

    const result: any = tournamentEngine.qualifierDrawPositionAssignment({
      ...action.payload,
      qualifyingParticipantId,
    });
    expect(result.success).toEqual(true);
    expect(assignmentAt(qualifierSeat)).toMatchObject({ participantId: qualifyingParticipantId, qualifier: true });
    expectClean();
  });
});
