import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP_TO_SF, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';

const first = '2026-10-27T10:00:00.000Z';
const later = '2026-10-27T12:00:00.000Z';
const consolation = 'Consolation';

afterEach(() => {
  setClock();
  vi.restoreAllMocks();
});

function prepare(
  drawId: string,
  seed: number,
  drawSize: number,
  participantsCount: number,
  drawType: string,
  propagateBye = true,
) {
  setClock(first);
  const policy = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: propagateBye } };
  expect(prepareDraw({ seed, drawSize, participantsCount, drawType, propagateExitStatus: true }, drawId, policy)).toBe(
    true,
  );

  function at(round: number, position: number, name = consolation, record = storedRecord()) {
    const structure = record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
    return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  }

  function enter(round: number, position: number, outcome: object, name = 'Main') {
    const matchUpId = at(round, position, name).matchUpId;
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
    expect(drawInvariants(storedRecord())).toEqual([]);
  }

  function omitLink(round: number, position: number) {
    const saved = structuredClone(storedRecord());
    const receiver = at(round, position, consolation, saved);
    expect(receiver.winnerMatchUpId).toBeTruthy();
    delete receiver.winnerMatchUpId;
    expect(engine.setState(saved, false).success).toBe(true);
    expect(drawInvariants(storedRecord())).toEqual([]);
    setClock(later);
    const whole = vi.spyOn(recording, 'recordWholeCall');
    const legacy = vi.spyOn(stateWriter, 'setMatchUpState');
    return () => {
      expect(whole).not.toHaveBeenCalled();
      expect(legacy).not.toHaveBeenCalled();
    };
  }

  function occupant(round: number, position: number, drawPosition: number) {
    const id = at(round, position).matchUpId;
    const match = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps.find((m) => m.matchUpId === id);
    const participant = match?.sides?.find((s) => s.drawPosition === drawPosition)?.participantId;
    expect(participant).toBeTruthy();
    return participant;
  }

  return { at, enter, omitLink, occupant };
}

// A walkover replaces the BYE at 2/4. The default awarded to that same player at 3/2 came from 2/3.
it.each([
  ['R22127', 'supersede-own-side'],
  ['R22139', 'supersede-own-side-steps'],
  ['R22147', 'supersede-own-side-late'],
  ['R22152', 'supersede-own-side-forward'],
])('%s keeps the independent default and its beneficiary', (_, drawId) => {
  const { at, enter, omitLink, occupant } = prepare(drawId, 20733977, 16, 13, FEED_IN_CHAMPIONSHIP_TO_SF);
  enter(1, 4, { winningSide: 2 });
  enter(1, 5, { winningSide: 2 });
  enter(1, 6, { matchUpStatus: RETIRED, winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } });
  enter(1, 7, { winningSide: 1 });
  enter(2, 2, { matchUpStatus: DOUBLE_WALKOVER });
  enter(1, 2, { matchUpStatus: DEFAULTED, winningSide: 1 });
  const relay = () => enter(1, 3, { matchUpStatus: DOUBLE_DEFAULT }, consolation);
  const forward = drawId.endsWith('forward');
  if (!forward) relay();
  enter(2, 2, { matchUpStatus: DEFAULTED, winningSide: 1 });
  if (forward) relay();
  enter(2, 1, { matchUpStatus: DOUBLE_WALKOVER });

  const native = omitLink(2, 4);
  const player = occupant(2, 4, 13);
  const before = structuredClone([at(3, 2), at(4, 2)]);
  enter(2, 1, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(at(2, 4)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(at(3, 2)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(occupant(3, 2, 13)).toBe(player);
  expect(occupant(4, 2, 13)).toBe(player);
  expect([at(3, 2), at(4, 2)]).toStrictEqual(before);
  native();
});

it('R17758 keeps both BYEs beyond the walkover unchanged', () => {
  const { at, enter, omitLink, occupant } = prepare('stall-scale-off-20030075', 20030075, 8, 5, FEED_IN_CHAMPIONSHIP);
  enter(1, 3, { winningSide: 2 });
  enter(2, 2, { matchUpStatus: DOUBLE_WALKOVER });
  enter(2, 1, { matchUpStatus: DOUBLE_DEFAULT });
  const native = omitLink(2, 2);
  const player = occupant(2, 2, 6);
  const before = structuredClone([at(3, 1), at(4, 1)]);
  enter(2, 1, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(at(2, 2)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(occupant(3, 1, 6)).toBe(player);
  expect(occupant(4, 1, 6)).toBe(player);
  expect([at(3, 1), at(4, 1)]).toStrictEqual(before);
  native();
});

it('R16941 keeps the time of the existing walkover and leaves the next round untouched', () => {
  const { at, enter, omitLink, occupant } = prepare(
    'census-f2-20493725',
    20493725,
    8,
    8,
    FEED_IN_CHAMPIONSHIP_TO_SF,
    false,
  );
  enter(1, 4, { matchUpStatus: DOUBLE_WALKOVER });
  enter(1, 3, { winningSide: 2 });
  const native = omitLink(1, 2);
  const player = occupant(1, 2, 5);
  const before = structuredClone(at(2, 2));
  const award = { matchUpStatus: WALKOVER, winningSide: 1, schedule: { scoredTime: first } };
  expect(at(1, 2)).toMatchObject(award);
  enter(1, 4, { matchUpStatus: WALKOVER, winningSide: 1 });
  expect(at(1, 2)).toMatchObject(award);
  expect(occupant(2, 2, 5)).toBe(player);
  expect(at(2, 2)).toStrictEqual(before);
  native();
});
