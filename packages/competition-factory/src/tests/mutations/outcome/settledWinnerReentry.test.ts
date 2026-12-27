import { stored } from './clearRecord';
import {
  expectPlayedParity,
  playCall,
  prepareCall,
  type RecordedCall,
} from '@Tests/testHarness/outcome/recordedCallHarness';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { setSubscriptions } from '@Global/state/globalState';

import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  SINGLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

import type { HydratedMatchUp } from '@Types/hydrated';

afterEach(() => {
  vi.restoreAllMocks();

  setSubscriptions({ subscriptions: {} });
  setClock();
});

function repeatedWinner(drawType: typeof DOUBLE_ELIMINATION | typeof SINGLE_ELIMINATION) {
  return prepareCall(() => {
    const drawId = 'd';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize: 8, drawId }],
      setState: true,
      nonRandom: 1,
    });
    const matches = (): HydratedMatchUp[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const first = matches().filter(
      (m) => m.roundNumber === 1 && (drawType === SINGLE_ELIMINATION || m.structureName === 'Main'),
    );
    const source = first.find((m) => m.roundPosition === 1)!;
    const backdraw = drawType === DOUBLE_ELIMINATION;
    const other = first.find(
      (m) =>
        m.matchUpId !== source.matchUpId &&
        (backdraw ? m.loserMatchUpId === source.loserMatchUpId : m.winnerMatchUpId === source.winnerMatchUpId),
    )!;
    const params = { drawId, matchUpId: source.matchUpId, outcome: { winningSide: 1 }, propagateExitStatus: true };
    expect(
      tournamentEngine.setMatchUpStatus({
        ...params,
        matchUpId: other.matchUpId,
        outcome: backdraw ? { matchUpStatus: WALKOVER, winningSide: 1 } : { matchUpStatus: DOUBLE_WALKOVER },
      }).success,
    ).toBe(true);
    expect(tournamentEngine.setMatchUpStatus(params).success).toBe(true);
    const after = matches();
    expect(after.find((m) => m.matchUpId === source.matchUpId)?.matchUpStatus).toBe(COMPLETED);
    const award = after.find((m) => m.matchUpId === (backdraw ? source.loserMatchUpId : source.winnerMatchUpId))!;
    expect(award.matchUpStatus).toBe(WALKOVER);
    const winnerId = award.sides?.find((s) => s.sideNumber === award.winningSide)?.participantId;
    expect(winnerId).toBeTruthy();
    expect(
      after.find((m) => m.matchUpId === award.winnerMatchUpId)?.sides?.some((s) => s.participantId === winnerId),
    ).toBe(true);
    return params;
  });
}

function compare(call: RecordedCall) {
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  recorder.mockReturnValue(undefined);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const reference = playCall(call);
  expect(reference.result.success).toBe(true);
  {
    writer.mockClear();
    const actual = playCall(call);
    expect(writer).not.toHaveBeenCalled();
    expectReturnParity(actual, reference);
    expect(actual.arrayStack).toBe(reference.arrayStack);
    expect(actual.record).toEqual(reference.record);
    expect(actual.graph).toEqual(reference.graph);
    expect(actual.notices).toEqual(reference.notices);
  }
  expect(recorder).not.toHaveBeenCalled();
  return reference;
}

it.each([DOUBLE_ELIMINATION, SINGLE_ELIMINATION] as const)(
  '%s repeats a completed winner with a standing exit award',
  (drawType) => {
    compare(repeatedWinner(drawType));
  },
);

it('a new exit meets the standing walkover even when the same player wins again', () => {
  const { params } = repeatedWinner(DOUBLE_ELIMINATION);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const result = tournamentEngine.setMatchUpStatus({
    ...params,
    outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
  });
  expect(result.success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();

  const draw = tournamentEngine.getTournament().tournamentRecord.events![0].drawDefinitions![0];
  const backdraw = draw.structures!.find((s) => s.structureName === 'Backdraw')!;
  const meeting = matchUpsOf(backdraw)!.find((m) => m.matchUpStatus === DOUBLE_WALKOVER);
  expect(meeting).toBeDefined();
  expect(meeting!.winningSide).toBeUndefined();
  const receipts = Object.values(meeting!.sideExitProvenance ?? {});
  expect(receipts).toHaveLength(2);
  expect(receipts).toContainEqual(expect.objectContaining({ matchUpStatus: WALKOVER }));
  expect(receipts).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: params.matchUpId, matchUpStatus: DEFAULTED }),
  );
});

it.each([1, 2] as const)('keeps the first-match reservation when side %i wins again', (winningSide) => {
  const drawId = 'repeat-winner';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, drawId }],
    setState: true,
    nonRandom: 1,
  });
  const matches = (): HydratedMatchUp[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const main = (round: number, position: number) =>
    matches().find((m) => m.structureName === 'Main' && m.roundNumber === round && m.roundPosition === position)!;
  const enter = (matchUpId: string) =>
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide }, propagateExitStatus: true });
  for (const position of [1, 2]) expect(enter(main(1, position).matchUpId).success).toBe(true);
  const source = main(2, 1);
  const player = source.sides?.find((side) => side.sideNumber === winningSide)?.participantId;
  expect(player).toBeTruthy();
  expect(enter(source.matchUpId).success).toBe(true);
  const consolation = () =>
    tournamentEngine
      .getTournament()
      .tournamentRecord.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Consolation')!;
  const held = structuredClone(consolation());
  expect(positionAssignmentsOf(held)?.some((s) => s.bye && s.byeFromPropagation)).toBe(true);
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  expect(enter(source.matchUpId).success).toBe(true);
  expect(record).not.toHaveBeenCalled();
  expect(positionAssignmentsOf(consolation())).toStrictEqual(positionAssignmentsOf(held));
  expect(matchUpsOf(consolation())).toStrictEqual(matchUpsOf(held));
  expect(main(3, 1).sides?.filter((side) => side.participantId === player)).toHaveLength(1);
});

it('refreshes a stale arrival label when the winner is entered again', () => {
  const call = repeatedWinner(SINGLE_ELIMINATION);
  const matches = matchUpsOf(call.prepared.events![0].drawDefinitions![0].structures![0])!;
  const entry = matches
    .flatMap((m) => Object.values(m.sideExitProvenance ?? {}))
    .find((e) => e.sourceMatchUpId === call.params.matchUpId && e.previousMatchUpStatus === COMPLETED);
  expect(entry).toBeDefined();
  const landing = matches.find((m) => Object.values(m.sideExitProvenance ?? {}).includes(entry!))!;
  const receipts = structuredClone(landing.sideExitProvenance);
  entry!.previousMatchUpStatus = WALKOVER;
  compare(call);
  expect(stored(landing.matchUpId).sideExitProvenance).toStrictEqual(receipts);
});

it.each([COMPASS, CURTIS_CONSOLATION] as const)(
  '%s keeps both paths when a winner is repeated past an automatic award',
  (drawType) => {
    const call = prepareCall(() => {
      const drawId = 'd';
      const compass = drawType === COMPASS;
      const config = {
        drawType,
        drawSize: 16,
        propagateExitStatus: true,
        participantsCount: compass ? 13 : 15,
        seed: compass ? 6141834 : 20460127,
      };
      expect(prepareDraw(config, drawId, { progression: { doubleExitPropagateBye: false } })).toBe(true);
      const find = (name: string, round: number, position: number): HydratedMatchUp =>
        tournamentEngine
          .allDrawMatchUps({ drawId, inContext: true })
          .matchUps.find(
            (m: HydratedMatchUp) => m.structureName === name && m.roundNumber === round && m.roundPosition === position,
          )!;
      const enter = (position: number, outcome: Record<string, unknown>) => {
        const matchUpId = find(compass ? 'East' : 'Main', 1, position).matchUpId;
        expect(
          tournamentEngine.setMatchUpStatus({ drawId, matchUpId, propagateExitStatus: true, outcome }).success,
        ).toBe(true);
      };
      if (compass) {
        enter(2, { matchUpStatus: WALKOVER, winningSide: 2 });
        enter(3, { winningSide: 1 });
        enter(4, { winningSide: 1 });
        const params = {
          drawId,
          matchUpId: find('West', 1, 2).matchUpId,
          propagateExitStatus: true,
          outcome: { winningSide: 2 },
        };
        expect(tournamentEngine.setMatchUpStatus(params).success).toBe(true);
        expect(find('West', 2, 1).matchUpStatus).toBe(WALKOVER);
        return params;
      }
      enter(2, { matchUpStatus: DEFAULTED, winningSide: 1 });
      enter(3, { matchUpStatus: WALKOVER, winningSide: 1 });
      enter(4, { winningSide: 1 });
      enter(5, { matchUpStatus: DOUBLE_WALKOVER });
      enter(6, { winningSide: 1 });
      enter(7, { matchUpStatus: DOUBLE_WALKOVER });
      enter(8, { matchUpStatus: WALKOVER, winningSide: 1 });
      const source = find('Consolation 1', 1, 2);
      expect(source.matchUpStatus).toBe(WALKOVER);
      expect(find('Consolation 1', 3, 1).matchUpStatus).toBe(DEFAULTED);
      return {
        drawId,
        matchUpId: source.matchUpId,
        propagateExitStatus: true,
        outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
      };
    });
    const previous = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const reference = playCall(call);
    previous.mockRestore();
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const actual = playCall(call);
    expect(actual.result.success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
    expectPlayedParity(actual, reference);
  },
);
