import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { isDeepStrictEqual } from 'node:util';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FEED_IN_CHAMPIONSHIP, MAIN } from '@Constants/drawDefinitionConstants';
import type { MatchUp, PositionAssignment } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';

/**
 * A player holds a walkover or default in a second-round match, awarded to the place nobody has reached yet.
 * When the winner of the other first-round match arrives, they take the award and go on, and the player who
 * exited crosses to the linked structure. That is one placement. No BYE is put on the seat first and taken
 * back out, so nothing along the path such a BYE would travel is written, stamped or announced.
 */
const drawId = 'no-bye-placed-and-taken-back';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    matches().find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );

type Stored = { matchUps: Map<string, MatchUp>; seats: Map<string, PositionAssignment[]> };

/** every stored matchUp and every structure's seats, as copies */
function stored(): Stored {
  const draw = defined(storedRecord().events?.[0].drawDefinitions?.[0]);
  const matchUps = new Map<string, MatchUp>();
  const seats = new Map<string, PositionAssignment[]>();
  for (const structure of draw.structures ?? []) {
    seats.set(structure.structureId, structuredClone(positionAssignmentsOf(structure) ?? []));
    for (const matchUp of matchUpsOf(structure) ?? []) matchUps.set(matchUp.matchUpId, structuredClone(matchUp));
  }
  return { matchUps, seats };
}

const unstamped = ({ updatedAt: _stamp, ...matchUp }: MatchUp) => matchUp;
const byes = (assignments: PositionAssignment[]) =>
  assignments.filter((seat) => seat.bye).map((seat) => seat.drawPosition);

const scored = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide }).outcome;
const results: [string, (winningSide: number) => MatchUpOutcome][] = [
  ['a scored result', scored],
  ['a walkover', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a default', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
  ['a retirement', retired],
];

const cases = [FEED_IN_CHAMPIONSHIP, COMPASS].flatMap((drawType) =>
  [WALKOVER, DEFAULTED].flatMap((exit) =>
    [1, 2].flatMap((present) =>
      results.flatMap(([name, outcome]) =>
        [1, 2].flatMap((winningSide) =>
          [undefined, true].map((propagateExitStatus) => ({
            carried: String(propagateExitStatus),
            propagateExitStatus,
            winningSide,
            drawType,
            present,
            outcome,
            exit,
            name,
          })),
        ),
      ),
    ),
  ),
);

describe.each(cases)(
  '$drawType: a $exit waits on side $present, then $name won by side $winningSide arrives (carried $carried)',
  ({ drawType, exit, present, outcome, winningSide, propagateExitStatus }) => {
    function arrive() {
      setClock('2026-10-25T00:00:00.000Z');
      const generated = mocks.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize: 16, drawId }],
        nonRandom: 400102,
        setState: true,
      });
      expect(generated.success).toBe(true);
      const [played, open] = present === 1 ? [main(1, 1), main(1, 2)] : [main(1, 2), main(1, 1)];
      expect(engine.setMatchUpStatus({ drawId, matchUpId: played.matchUpId, outcome: scored(1) }).success).toBe(true);
      const waiting = main(2, 1);
      const exited = defined(waiting.sides?.find((side) => side.participantId)?.participantId);
      // the place nobody has reached takes the award
      const entered = engine.setMatchUpStatus({
        outcome: { matchUpStatus: exit, winningSide: 3 - present },
        matchUpId: waiting.matchUpId,
        drawId,
      });
      expect(entered.success, JSON.stringify(entered.error)).toBe(true);
      expect(main(2, 1).matchUpStatus).toBe(exit);

      const before = stored();
      deleteNotices();
      // what each notice showed when it was sent
      const modified: MatchUp[] = [];
      const seated: { structureId: string; positionAssignments: PositionAssignment[] }[] = [];
      setSubscriptions({
        subscriptions: {
          [MODIFY_MATCHUP]: (payloads: { matchUp: MatchUp }[]) =>
            modified.push(...payloads.map(({ matchUp }) => structuredClone(matchUp))),
          [MODIFY_POSITION_ASSIGNMENTS]: (payloads: (typeof seated)[number][]) =>
            seated.push(
              ...payloads.map(({ structureId, positionAssignments }) => ({
                positionAssignments: structuredClone(positionAssignments),
                structureId,
              })),
            ),
        },
      });
      setClock('2026-10-25T00:01:00.000Z');
      const result = engine.setMatchUpStatus({
        outcome: outcome(winningSide),
        matchUpId: open.matchUpId,
        propagateExitStatus,
        drawId,
      });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
      const after = stored();
      return { before, after, exited, modified, seated, awarded: main(2, 1), arrival: main(1, open.roundPosition) };
    }

    it('places the player who exited, and no BYE anywhere', () => {
      const { before, after, exited, awarded, arrival } = arrive();
      // the arriving winner takes the award and goes on
      const winner = defined(arrival.sides?.find((side) => side.sideNumber === winningSide)?.participantId);
      expect(awarded.matchUpStatus).toBe(exit);
      expect(awarded.sides?.find((side) => side.sideNumber === awarded.winningSide)?.participantId).toBe(winner);
      expect(main(3, 1).sides?.map((side) => side.participantId)).toContain(winner);
      // the player who exited has crossed to a linked structure, onto a seat that was empty
      const landed = matches().filter(
        (m) => m.stage !== MAIN && m.sides?.some((side) => side.participantId === exited),
      );
      expect(landed.length).toBeGreaterThan(0);
      for (const [structureId, seats] of after.seats) {
        expect(byes(seats), structureId).toEqual(byes(defined(before.seats.get(structureId))));
      }
      for (const [matchUpId, matchUp] of after.matchUps) {
        if (matchUp.matchUpStatus === BYE) expect(before.matchUps.get(matchUpId)?.matchUpStatus).toBe(BYE);
      }
    });

    it('stamps only what it changed', () => {
      const { before, after } = arrive();
      let changed = 0;
      for (const [matchUpId, matchUp] of after.matchUps) {
        const was = defined(before.matchUps.get(matchUpId));
        if (isDeepStrictEqual(unstamped(matchUp), unstamped(was))) {
          expect(matchUp.updatedAt, `${matchUp.roundNumber}/${matchUp.roundPosition}`).toStrictEqual(was.updatedAt);
        } else changed += 1;
      }
      expect(changed).toBeGreaterThanOrEqual(3);
    });

    it('announces only what it changed, and never a BYE', () => {
      const { before, after, modified, seated } = arrive();
      expect(modified.length).toBeGreaterThanOrEqual(3);
      for (const matchUp of modified) {
        const was = defined(before.matchUps.get(matchUp.matchUpId));
        const now = defined(after.matchUps.get(matchUp.matchUpId));
        const place = `${matchUp.roundNumber}/${matchUp.roundPosition}`;
        expect(isDeepStrictEqual(unstamped(now), unstamped(was)), `announced unchanged: ${place}`).toBe(false);
        if (was.matchUpStatus !== BYE) expect(matchUp.matchUpStatus, place).not.toBe(BYE);
        // what is announced is what is stored
        expect(matchUp.matchUpStatus ?? TO_BE_PLAYED, place).toBe(now.matchUpStatus ?? TO_BE_PLAYED);
      }
      expect(seated.length).toBeGreaterThan(0);
      for (const { structureId, positionAssignments } of seated) {
        const was = defined(before.seats.get(structureId));
        const now = defined(after.seats.get(structureId));
        expect(isDeepStrictEqual(now, was), `announced unchanged seats: ${structureId}`).toBe(false);
        expect(byes(positionAssignments), structureId).toEqual(byes(was));
      }
    });
  },
);
