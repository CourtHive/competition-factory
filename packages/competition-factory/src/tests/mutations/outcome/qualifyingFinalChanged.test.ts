import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getTournamentRecords } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'qualifying-final-changed';
const qualifyingProfiles = [
  { structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2, participantsCount: 8 }] },
];

type Flags = { autoPlaceQualifiers?: boolean; autoReplaceQualifiers?: boolean; autoRemoveQualifiers?: boolean };

const qualifying = (roundNumber: number, roundPosition: number) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find(
        (m) => m.stage === QUALIFYING && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
      ),
  );
const enter = (roundNumber: number, roundPosition: number, outcome: MatchUpOutcome, progression: Flags = {}) => {
  const { matchUpId } = qualifying(roundNumber, roundPosition);
  const result = engine.setMatchUpStatus({ policyDefinitions: { progression }, matchUpId, outcome, drawId });
  expect(result.success).toBe(true);
  return result;
};

/** an 8 draw with two places for qualifiers, one of its two qualifying finals won by side 1 */
function decidedFinal(progression: Flags) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount: 6, qualifyingProfiles, drawId } as any],
    nonRandom: 5,
    setState: true,
  });
  enter(1, 1, { winningSide: 1 });
  enter(1, 2, { winningSide: 1 });
  enter(2, 1, { winningSide: 1 }, progression);
  const [winner, loser] = defined(qualifying(2, 1).sides).map((side) => defined(side.participantId));
  return { winner, loser };
}

/** who holds the main draw's two places for qualifiers */
function places() {
  const { events } = Object.values(getTournamentRecords())[0] as Tournament;
  const main = events?.[0].drawDefinitions?.[0].structures?.find((structure) => structure.stage === MAIN);
  return defined(positionAssignmentsOf(main))
    .filter((assignment) => assignment.qualifier)
    .flatMap(({ participantId }) => participantId ?? []);
}

function planned<T>(call: () => T): T {
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const result = call();
  expect(recorded).not.toHaveBeenCalled();
  recorded.mockRestore();
  return result;
}

const otherWinner: [string, MatchUpOutcome][] = [
  ['a win', { winningSide: 2 }],
  ['a walkover', { matchUpStatus: WALKOVER, winningSide: 2 }],
];

afterEach(() => {
  vi.restoreAllMocks();
});

/** the main draw's first match of the qualifier given */
const mainMatchOf = (participantId: string) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.stage === MAIN && m.sides?.some((side) => side.participantId === participantId)),
  );

describe.each(['planned', 'written directly'])('a replaced qualifier, %s', (writer) => {
  const replace = () => {
    if (writer !== 'planned') vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    return enter(2, 1, { winningSide: 2 }, { autoReplaceQualifiers: true });
  };

  it('gives the place to the new winner while the main draw match is unplayed', () => {
    const { winner, loser } = decidedFinal({ autoPlaceQualifiers: true });
    const { matchUpId, drawPositions } = mainMatchOf(winner);
    expect(replace().qualifierReplaced).toBe(true);
    expect(places()).toEqual([loser]);
    expect(mainMatchOf(loser)).toMatchObject({ matchUpId, drawPositions });
  });

  it('has nothing to replace where the first winner was never placed', () => {
    decidedFinal({});
    expect(replace().qualifierReplaced).toBeUndefined();
    expect(places()).toEqual([]);
  });
});

describe('a decided qualifying final is changed', () => {
  it.each(otherWinner)('%s for the other side takes the one place, where qualifiers are replaced', (_name, outcome) => {
    const { winner, loser } = decidedFinal({ autoPlaceQualifiers: true });
    expect(places()).toEqual([winner]);
    const progression = { autoPlaceQualifiers: true, autoReplaceQualifiers: true };
    const result = planned(() => enter(2, 1, outcome, progression));
    expect(result.qualifierReplaced).toBe(true);
    expect(places()).toEqual([loser]);
  });

  it.each(otherWinner)('%s for the other side leaves the place as it is without that policy', (_name, outcome) => {
    const { winner } = decidedFinal({ autoPlaceQualifiers: true });
    planned(() => enter(2, 1, outcome));
    expect(places()).toEqual([winner]);
    expect(qualifying(2, 1).winningSide).toBe(2);
  });

  it.each(otherWinner)(
    '%s for the other side is given no second place where only placing is automatic',
    (_name, outcome) => {
      const { winner, loser } = decidedFinal({ autoPlaceQualifiers: true });
      const progression = { autoPlaceQualifiers: true };
      const result = planned(() => enter(2, 1, outcome, progression));
      expect(result.qualifierPlaced).toBeUndefined();
      expect(places()).toEqual([winner]);

      // once the result is cleared the place is open, and the new winner takes one
      planned(() => enter(2, 1, { matchUpStatus: TO_BE_PLAYED }, progression));
      expect(places()).toEqual([]);
      expect(planned(() => enter(2, 1, outcome, progression)).qualifierPlaced).toBe(true);
      expect(places()).toEqual([loser]);
    },
  );

  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)('to %s: the place is open again', (matchUpStatus) => {
    decidedFinal({ autoPlaceQualifiers: true });
    planned(() => enter(2, 1, { matchUpStatus }));
    expect(places()).toEqual([]);
    expect(qualifying(2, 1)).toMatchObject({ matchUpStatus });

    // the other double exit, then a winner after all
    const other = matchUpStatus === DOUBLE_WALKOVER ? DOUBLE_DEFAULT : DOUBLE_WALKOVER;
    planned(() => enter(2, 1, { matchUpStatus: other }));
    expect(places()).toEqual([]);
    planned(() => enter(2, 1, { matchUpStatus: TO_BE_PLAYED }));
    expect(qualifying(2, 1)).toMatchObject({ matchUpStatus: TO_BE_PLAYED });
  });

  it('gives the winner a place on a second entry only where they have none', () => {
    const { winner } = decidedFinal({});
    expect(places()).toEqual([]);
    const progression = { autoPlaceQualifiers: true };
    expect(planned(() => enter(2, 1, { winningSide: 1 }, progression)).qualifierPlaced).toBe(true);
    expect(places()).toEqual([winner]);
    planned(() => enter(2, 1, { winningSide: 1 }, progression));
    expect(places()).toEqual([winner]);
  });
});
