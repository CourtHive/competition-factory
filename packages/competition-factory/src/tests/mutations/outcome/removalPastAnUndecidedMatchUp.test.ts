import { expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { setSubscriptions } from '@Global/state/globalState';
import { setClock } from '@Tools/clock';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants and types
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

// A converted record can hold a winner past a semifinal nobody played.
// Follow the winner links only. The lower finalist still earned their place.
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  vi.restoreAllMocks();
});

function standing() {
  const structure = storedRecord().events![0].drawDefinitions![0].structures![0];
  return structuredClone({
    places: positionAssignmentsOf(structure),
    matches: matchUpsOf(structure)!.map(({ updatedAt, schedule, ...match }) => match),
  });
}

const clear = {
  score: { scoreStringSide1: '', scoreStringSide2: '' },
  matchUpStatus: TO_BE_PLAYED,
  winningSide: undefined,
};

const CALLS: [string, object, number | undefined][] = [
  ['cleared', clear, undefined],
  ['given to the other side', { matchUpStatus: COMPLETED, winningSide: 2 }, 2],
];

describe.each([SINGLES, DOUBLES])('%s outcome pipeline', (eventType) => {
  it.each(CALLS)(
    'a result %s takes its winner out of the round after the undecided matchUp',
    (_name, outcome, side) => {
      const {
        tournamentRecord,
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType: SINGLE_ELIMINATION, drawSize: 8, eventType }],
      });
      tournamentEngine.setState(structuredClone(tournamentRecord));
      const at = (roundNumber: number, roundPosition: number) =>
        tournamentEngine
          .allDrawMatchUps({ drawId })
          .matchUps.find((matchUp) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition);
      const won = { matchUpStatus: COMPLETED, winningSide: 1 };
      // the final awaits the upper finalist
      for (const [roundNumber, roundPosition] of [
        [1, 3],
        [1, 4],
        [2, 2],
      ]) {
        const { matchUpId } = at(roundNumber, roundPosition);
        expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: won }).success).toEqual(true);
      }

      const lower = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      const matchUpId = at(1, 1).matchUpId;
      if (side) expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
      const fresh = standing();
      tournamentEngine.setState(lower);
      expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: won }).success).toBe(true);

      // the converter's shape: the first matchUp's winner stands in the final, past a semifinal nobody has played
      const record = tournamentEngine.getTournament().tournamentRecord;
      const matchUps = record.events[0].drawDefinitions[0].structures[0].matchUps;
      const source = matchUps.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
      const final = matchUps.find((matchUp) => matchUp.roundNumber === 3);
      const [winnerPosition, loserPosition] = source.drawPositions;
      const lowerFinalist = final.drawPositions.find(Boolean);
      const params = { drawId, matchUpId, outcome };
      const expected = playCall({ prepared: record, params });
      expect(expected.result.success).toBe(true);
      expect(standing()).toStrictEqual(fresh);
      final.drawPositions = [winnerPosition, lowerFinalist];
      tournamentEngine.setState(record);
      expect(tournamentEngine.getDrawInconsistencies({ drawId }).valid).toEqual(false);

      const recorder = vi.spyOn(recording, 'recordWholeCall');
      const actual = playCall({ prepared: record, params });
      expectReturnParity(actual, expected);
      expect(actual.notices.some((n) => n.startsWith(MODIFY_MATCHUP) && n.includes(matchUpId))).toBe(true);
      expect(recorder).not.toHaveBeenCalled();
      expect(actual.v1Writes).toBe(0);
      expect(standing()).toStrictEqual(fresh);

      const stored = (roundNumber: number) =>
        tournamentEngine
          .getEvent({ drawId })
          .drawDefinition.structures[0].matchUps.find(
            (matchUp) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === 1,
          );
      const positions = (roundNumber: number) => (stored(roundNumber).drawPositions ?? []).filter(Boolean);
      expect(stored(1).winningSide).toEqual(side);
      // the old winner stands nowhere beyond the source; the lower finalist keeps the final
      expect(positions(3)).toEqual([lowerFinalist]);
      expect(positions(2)).toEqual(side ? [loserPosition] : []);
    },
  );
});
