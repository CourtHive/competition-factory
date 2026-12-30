import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import * as planner from '@Mutate/matchUps/outcome/plan';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { IN_PROGRESS, DEFAULTED, WALKOVER, DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

const drawId = 'removed-award';
const structures = () => storedRecord().events![0].drawDefinitions![0].structures!;

// Derive the team from its seat. A departed team's details can still be stored on the side.
function checkLineUps() {
  const teams = new Map(storedRecord().participants!.map((p) => [p.participantId, p.individualParticipantIds]));
  for (const structure of structures()) {
    const seats = new Map(positionAssignmentsOf(structure)?.map((a) => [a.drawPosition, a.participantId]));
    for (const dual of matchUpsOf(structure) ?? []) {
      const positions = (dual.drawPositions ?? []).filter(Boolean).sort((a, b) => a - b);
      for (const side of dual.sides ?? []) {
        if (!side.lineUp?.length) continue;
        const position = positions[positions.length === 1 ? 0 : side.sideNumber! - 1];
        const members = teams.get(seats.get(position)!);
        const label = [structure.structureName, dual.roundNumber, dual.roundPosition, side.sideNumber].join('|');
        expect(members, label).toBeDefined();
        expect(members, label).toEqual(expect.arrayContaining(side.lineUp.map((player) => player.participantId)));
      }
    }
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const draws = [
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
];
const corrections = draws.flatMap((drawType) => {
  const drawSize = drawType === CURTIS_CONSOLATION ? 16 : 8;
  // The first two matches feed opposite sides of the same dual.
  return [1, 2].flatMap((roundPosition) =>
    [DOUBLE_WALKOVER, DOUBLE_DEFAULT].map((matchUpStatus) => ({
      drawType,
      drawSize,
      participantsCount: drawSize,
      roundPosition,
      winningSide: 1,
      matchUpStatus,
    })),
  );
});

it.each([
  {
    drawType: COMPASS,
    drawSize: 16,
    participantsCount: 13,
    roundPosition: 5,
    winningSide: 2,
    matchUpStatus: DOUBLE_WALKOVER,
  },
  ...corrections,
])(
  'releases the lineup after $drawType 1/$roundPosition changes to $matchUpStatus',
  ({ drawType, drawSize, participantsCount, roundPosition, winningSide, matchUpStatus }) => {
    const call = prepareCall(() => {
      mocksEngine.generateTournamentRecord({
        policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
        drawProfiles: [
          { drawType, drawSize, participantsCount, eventType: TEAM, tieFormat: resolveTieFormat('COLLEGE_D3'), drawId },
        ],
        nonRandom: 400101,
        setState: true,
      });
      expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
      checkLineUps();
      const source = structures().find(
        (s) => s.structureName === (drawType === COMPASS || drawType === OLYMPIC ? 'East' : 'Main'),
      );
      const dual = matchUpsOf(source)!.find((m) => m.roundNumber === 1 && m.roundPosition === roundPosition)!;
      const params = { drawId, matchUpId: dual.matchUpId, propagateExitStatus: true, allowChangePropagation: true };
      // With lines, the withheld writer leaves a blank score on a double
      // walkover where the current writer and a fresh draw have no score.
      const win = { ...params, outcome: { winningSide } };
      const result =
        matchUpStatus === DOUBLE_WALKOVER
          ? engine.setMatchUpStatus({ ...win, disableAutoCalc: true })
          : playFixtureResult(win);
      expect(result.success).toBe(true);
      checkLineUps();
      return { ...params, outcome: { matchUpStatus } };
    });

    compare(call);
  },
);

function compare(call: ReturnType<typeof prepareCall>) {
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const withheld = vi.spyOn(planner, 'planOutcome').mockReturnValue({ abstain: 'exit' });
  const reference = playCall(call);
  withheld.mockRestore();
  expect(reference.result.success).toBe(true);
  expect(writer).toHaveBeenCalled();
  checkLineUps();
  vi.clearAllMocks();

  const actual = playCall(call);
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
  checkLineUps();
  expectReturnParity(actual, reference);
  expect(actual.graph).toStrictEqual(reference.graph);
  expect(actual.notices.toSorted()).toStrictEqual(reference.notices.toSorted());
}

it('keeps both advances when releasing a lineup past a BYE', () => {
  const call = prepareCall(() => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
      drawProfiles: [
        {
          drawType: DOUBLE_ELIMINATION,
          drawSize: 8,
          participantsCount: 6,
          eventType: TEAM,
          tieFormat: resolveTieFormat('USTA_COLLEGE'),
          drawId,
        },
      ],
      nonRandom: 400101,
      setState: true,
    });
    expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
    checkLineUps();
    const main = structures().find((s) => s.structureName === 'Main');
    const at = (round: number, position: number) => ({
      drawId,
      propagateExitStatus: true,
      allowChangePropagation: true,
      matchUpId: matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId,
    });
    const apply = (
      round: number,
      position: number,
      outcome: { winningSide?: number; matchUpStatus?: MatchUpStatusUnion },
    ) => {
      expect(playFixtureResult({ ...at(round, position), outcome }).success).toBe(true);
      checkLineUps();
    };
    apply(1, 3, { winningSide: 1 });
    apply(1, 2, { matchUpStatus: IN_PROGRESS });
    apply(1, 2, { matchUpStatus: WALKOVER, winningSide: 2 });
    apply(1, 2, { winningSide: 2 });
    apply(2, 2, { matchUpStatus: DEFAULTED, winningSide: 2 });
    apply(2, 2, { winningSide: 2 });
    return { ...at(1, 2), outcome: { matchUpStatus: DOUBLE_DEFAULT } };
  });
  compare(call);
  const backdraw = structures().find((s) => s.structureName === 'Backdraw');
  expect(matchUpsOf(backdraw)!.find((m) => m.roundNumber === 3)?.drawPositions).toEqual([3, 4]);
});

it('drops a legacy empty winner when a held award and a BYE advance to the same matchUp', () => {
  const call = prepareCall(() => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6, drawId }],
      nonRandom: 20072949,
      setState: true,
    });
    const main = structures().find((s) => s.structureName === 'Main');
    const at = (round: number, position: number) => ({
      drawId,
      propagateExitStatus: false,
      allowChangePropagation: false,
      matchUpId: matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId,
    });
    expect(engine.setMatchUpStatus({ ...at(1, 2), outcome: { winningSide: 1 } }).success).toBe(true);
    expect(
      engine.setMatchUpStatus({ ...at(2, 1), outcome: { matchUpStatus: DEFAULTED, winningSide: 1 } }).success,
    ).toBe(true);
    return { ...at(1, 3), outcome: { matchUpStatus: DOUBLE_WALKOVER } };
  });
  const landing = (drawStructures: ReturnType<typeof structures>) =>
    matchUpsOf(drawStructures.find((s) => s.structureName === 'Backdraw'))!.find((m) => m.roundNumber === 3)!;
  // Frozen draw 57723 predates empty-key removal. Recreate its own, valueless property on the saved input.
  const saved = landing(call.prepared.events![0].drawDefinitions![0].structures!);
  Object.defineProperty(saved, 'winningSide', { configurable: true, enumerable: true, writable: true });
  expect(Object.hasOwn(saved, 'winningSide')).toBe(true);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const actual = playCall(call);
  expect(actual.result.success).toBe(true);
  expect(whole).not.toHaveBeenCalled();
  const received = landing(structures());
  expect(received.drawPositions).toEqual([2, 7]);
  expect(Object.hasOwn(received, 'winningSide')).toBe(false);
});
