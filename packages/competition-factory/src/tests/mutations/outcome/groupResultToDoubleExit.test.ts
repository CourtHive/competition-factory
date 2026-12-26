import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { TALLY } from '@Constants/extensionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';

const drawId = 'group-result-to-double-exit';
const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 1 }).outcome;

/** The first match of a group after these results, with every position's standing in the draw. */
function outcomeOf(drawType: string, eventType: string, outcomes: MatchUpOutcome[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [
      { ...(eventType === TEAM && { tieFormatName: 'DOMINANT_DUO' }), drawSize: 4, eventType, drawType, drawId },
    ],
    nonRandom: 11,
    setState: true,
  });
  const matches = () =>
    (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter(({ matchUpTieId }) => !matchUpTieId);
  const { matchUpId } = matches()[0];
  for (const outcome of outcomes) {
    const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  }
  const { matchUpStatus, winningSide, score } = defined(matches().find((matchUp) => matchUp.matchUpId === matchUpId));
  const { drawDefinition } = engine.getEvent({ drawId });
  const groups = defined(drawDefinition.structures).flatMap(({ structures }) => structures ?? []);
  const standings = groups.flatMap(({ positionAssignments }) =>
    defined(positionAssignments).map((element) => [
      element.drawPosition,
      firstClassOrExtension({ attribute: 'tally', name: TALLY, element }),
    ]),
  );
  expect(standings.some(([, tally]) => tally)).toBe(true);
  return { scoreStringSide1: score?.scoreStringSide1 || undefined, matchUpStatus, winningSide, standings };
}

afterEach(() => vi.restoreAllMocks());

describe.each([ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF])('%s', (drawType) => {
  describe.each([SINGLES, TEAM])('%s', (eventType) => {
    const exits = ([WALKOVER, DEFAULTED, RETIRED] as const).map((matchUpStatus) => ({ matchUpStatus, winningSide: 1 }));
    const results: MatchUpOutcome[] = eventType === TEAM ? exits : [played, ...exits];

    it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
      'a result replaced by a %s stands as if it was never there',
      (status) => {
        const fresh = outcomeOf(drawType, eventType, [{ matchUpStatus: status }]);
        expect(fresh).toMatchObject({ matchUpStatus: status, winningSide: undefined });
        const recorder = vi.spyOn(recording, 'recordWholeCall');
        for (const result of results) {
          // a default keeps the points that were played, a walkover does not
          const kept = result === played && status === DOUBLE_DEFAULT ? { scoreStringSide1: '6-3 6-4' } : undefined;
          expect(outcomeOf(drawType, eventType, [result, { matchUpStatus: status }])).toEqual({ ...fresh, ...kept });
        }
        const other = status === DOUBLE_DEFAULT ? DOUBLE_WALKOVER : DOUBLE_DEFAULT;
        expect(outcomeOf(drawType, eventType, [{ matchUpStatus: other }, { matchUpStatus: status }])).toEqual(fresh);
        expect(recorder).not.toHaveBeenCalled();
      },
    );

    it('a winner entered over a double exit stands as a first result', () => {
      for (const result of exits) {
        const fresh = outcomeOf(drawType, eventType, [result]);
        const recorder = vi.spyOn(recording, 'recordWholeCall');
        expect(outcomeOf(drawType, eventType, [{ matchUpStatus: DOUBLE_WALKOVER }, result])).toEqual(fresh);
        expect(recorder).not.toHaveBeenCalled();
      }
    });
  });
});
