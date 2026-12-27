import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, drawId, frozenInstant, stored } from './clearRecord';

// constants and types
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const won = (winningSide: number) => ({ winningSide });
const walkover: MatchUpOutcome = { winningSide: 1, matchUpStatus: WALKOVER };
const both: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };

function enter(structure: number, round: number, position: number, outcome: MatchUpOutcome) {
  const matchUpId = matchUpsOf(draw().structures![structure])!.find(
    (m) => m.roundNumber === round && m.roundPosition === position,
  )!.matchUpId;
  const { stack, ...result } = engine.setMatchUpStatus({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
    drawId,
    matchUpId,
    outcome,
    propagateExitStatus: true,
  });
  expect(result.success).toBe(true);
  return { matchUpId, result };
}

function state() {
  return structuredClone(
    draw().structures!.map((structure) => ({
      positions: positionAssignmentsOf(structure),
      matches: matchUpsOf(structure)!.map(({ updatedAt, schedule, ...rest }) => rest),
    })),
  );
}

it.each([SINGLES, DOUBLES])('a %s correction withdraws the lone finalist before both paths close', (eventType) => {
  setClock(frozenInstant);
  const drawProfiles = [{ eventType, drawId, drawSize: 8, drawType: DOUBLE_ELIMINATION }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 400103 }).success).toBe(true);
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const start = structuredClone(storedRecord());
  function firstRounds() {
    enter(0, 1, 2, won(2));
    enter(0, 1, 1, walkover);
    enter(0, 1, 4, won(2));
    enter(0, 1, 3, both);
    enter(0, 2, 1, walkover);
  }
  const finish = () => enter(1, 3, 1, { matchUpStatus: DOUBLE_DEFAULT });
  firstRounds();
  enter(0, 3, 1, both);
  const fresh = finish();
  const standing = state();
  expect(standing[2].matches[0].matchUpStatus).toBe(BYE);
  expect(engine.setState(structuredClone(start)).success).toBe(true);
  firstRounds();
  finish();
  enter(0, 3, 1, both);
  expect(state()).toStrictEqual(standing);
  expect(engine.setState(start).success).toBe(true);
  firstRounds();
  enter(1, 3, 1, walkover);
  enter(0, 3, 1, both);
  const before = state();
  const changed = new Set<string>();
  let announced = false;
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
        batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      [MODIFY_DRAW_DEFINITION]: () => {
        announced = true;
      },
    },
  });
  const corrected = finish();
  expect(corrected).toStrictEqual(fresh);
  expect(stored(corrected.matchUpId)).not.toHaveProperty('score');
  expect(state()).toStrictEqual(standing);
  expect(announced).toBe(true);
  standing.forEach(({ matches }, i) =>
    matches.forEach((match, j) => {
      if (match.matchUpStatus !== before[i].matches[j].matchUpStatus)
        expect(changed.has(match.matchUpId), match.matchUpId).toBe(true);
    }),
  );
});
