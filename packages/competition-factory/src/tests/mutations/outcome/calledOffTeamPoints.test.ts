import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  ROUND_ROBIN,
  LUCKY_DRAW,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

const drawId = 'called-off-team-points';
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined };

function generate(drawType: string) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat: resolveTieFormat('COLLEGE_D3'), eventType: TEAM }],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const matchUps = () => engine.allDrawMatchUps({ drawId }).matchUps ?? [];
  const dualId = defined(matchUps().find((m) => m.roundNumber === 1 && m.tieMatchUps)).matchUpId;
  const dual = () => defined(matchUps().find((m) => m.matchUpId === dualId));
  return { dual, line: (index: number) => defined(dual().tieMatchUps)[index].matchUpId, dualId };
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}
const win = (winningSide: 1 | 2): MatchUpOutcome => ({ winningSide });
const positions = () => defined(engine.getEvent({ drawId }).drawDefinition?.structures).map(standing);
const standing = (structure: any): unknown =>
  structure.structures?.map(standing) ?? structure.positionAssignments?.map((assignment: any) => assignment.tally);

afterEach(() => vi.restoreAllMocks());

describe.each([SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, COMPASS, ROUND_ROBIN, LUCKY_DRAW])('%s', (drawType) => {
  it('a team match defaulted during play loses the points of each line cleared afterwards', () => {
    const { dual, dualId, line } = generate(drawType);
    // two of the singles, each worth one point
    const singles = defined(dual().tieMatchUps)
      .map((tie, index) => ({ tie, index }))
      .filter(({ tie }) => tie.matchUpType === 'SINGLES')
      .map(({ index }) => index);
    enter(line(singles[0]), win(1));
    enter(line(singles[1]), win(2));
    enter(dualId, { matchUpStatus: DOUBLE_DEFAULT });
    expect(dual().score?.scoreStringSide1).toBe('1-1');
    const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();

    enter(line(singles[0]), clear);
    expect(dual()).toMatchObject({ matchUpStatus: DOUBLE_DEFAULT, score: { scoreStringSide1: '0-1' } });
    const cleared = positions();

    enter(line(singles[1]), clear);
    expect(dual().matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(dual()).not.toHaveProperty('score');
    const empty = positions();
    expect(recorder).not.toHaveBeenCalled();

    // the same as a new draw that never held the cleared lines
    const other = generate(drawType);
    enter(other.dualId, { matchUpStatus: DOUBLE_DEFAULT });
    expect(positions()).toEqual(empty);
    const third = generate(drawType);
    enter(third.line(singles[1]), win(2));
    enter(third.dualId, { matchUpStatus: DOUBLE_DEFAULT });
    expect(third.dual().score).toEqual(expect.objectContaining({ scoreStringSide1: '0-1' }));
    expect(positions()).toEqual(cleared);
  });

  it('a team match that both teams conceded has no points to lose', () => {
    const { dual, dualId, line } = generate(drawType);
    enter(line(0), win(1));
    enter(dualId, { matchUpStatus: DOUBLE_WALKOVER });
    enter(line(0), clear);
    expect(dual().matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(dual()).not.toHaveProperty('score');
  });
});
