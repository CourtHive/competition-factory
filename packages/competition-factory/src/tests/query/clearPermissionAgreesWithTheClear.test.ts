import { attachTeamLineUps, fixtureCalls } from '@Tests/testHarness/outcome/fixtureResult';
import { reportOfferedActions, takeOfferedResult } from '@Tests/testHarness/offeredActions';
import { rng, SWEEP_DRAW_TYPES } from '@Tests/testHarness/exitPropagation/sweep';
import { getTournamentRecords } from '@Global/state/globalState';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { Tournament } from '@Types/tournamentTypes';
import mocks from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants
import { CANNOT_CHANGE_OUTCOME, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'clear-permission';
reportOfferedActions(import.meta.url);
const record = () => Object.values(getTournamentRecords())[0] as Tournament;
const matchUps = (): HydratedMatchUp[] => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];

function generate(drawType: string, eventType: string, nonRandom: number) {
  const team = eventType === TEAM && { tieFormat: resolveTieFormat('DOMINANT_DUO'), eventType };
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, ...team }],
    setState: true,
    nonRandom,
  });
  if (generated.error) return false;
  if (team) attachTeamLineUps(drawId);
  return true;
}

function clear(matchUpId: string) {
  const outcome: MatchUpOutcome = {
    matchUpStatus: TO_BE_PLAYED,
    score: { scoreStringSide1: '', scoreStringSide2: '' },
  };
  return engine.setMatchUpStatus({ matchUpId, outcome, drawId });
}

/** What the actions say about a clear, beside what the clear does. */
function asked(matchUp: HydratedMatchUp) {
  const { matchUpId } = matchUp;
  const { validActions, withheldActions } = engine.matchUpActions({ matchUpId, drawId });
  const offered = validActions.some(({ type }: { type: string }) => type === CLEAR_SCORE);
  const withheld = withheldActions?.find(({ type }: { type: string }) => type === CLEAR_SCORE);
  const { error, context } = clear(matchUpId);
  const at = [matchUp.structureName, matchUp.roundNumber, matchUp.roundPosition, matchUp.collectionPosition].join(' ');
  return {
    said: { offered, code: withheld?.code, blockedBy: withheld?.context?.blockingMatchUpId },
    done: { offered: !error, code: error?.code, blockedBy: context?.blockingMatchUpId },
    at,
  };
}

function play(random: () => number) {
  const ready = matchUps().filter(
    ({ sides, collectionId, winningSide }) =>
      !collectionId && !winningSide && sides?.every((side) => side.participantId),
  );
  const chosen = ready[Math.floor(random() * ready.length)];
  if (!chosen) return;
  const winningSide = 1 + Math.floor(random() * 2);
  const statuses = [undefined, undefined, WALKOVER, DEFAULTED, RETIRED, DOUBLE_WALKOVER, DOUBLE_DEFAULT];
  const matchUpStatus = statuses[Math.floor(random() * statuses.length)] as MatchUpOutcome['matchUpStatus'];
  const nobody = matchUpStatus === DOUBLE_WALKOVER || matchUpStatus === DOUBLE_DEFAULT;
  const [line] = random() < 0.4 ? (chosen.tieMatchUps ?? []) : [];
  const { matchUpId } = line ?? chosen;
  const outcome = { ...(matchUpStatus && { matchUpStatus }), ...(!nobody && { winningSide }) };
  // the draw is played forward with results its matchUps offer: a team's win on its lines, one line at a time
  for (const request of fixtureCalls({ propagateExitStatus: random() < 0.7, matchUpId, outcome, drawId })) {
    const offered = takeOfferedResult(request);
    if (!offered || !engine.setMatchUpStatus(offered.params).success) return;
  }
}

const decided = ({ matchUpStatus, winningSide }: HydratedMatchUp) =>
  !!winningSide || (!!matchUpStatus && matchUpStatus !== TO_BE_PLAYED && matchUpStatus !== BYE);

describe.each([SINGLES, TEAM])('%s', (eventType) => {
  // each draw is played forward on what its matchUps offer: about 5s alone, and several times that under coverage
  it(
    'offers a clear exactly where it succeeds, and otherwise gives its code and the result that holds it',
    { timeout: 120_000 },
    () => {
      const counts = { offered: 0, blocked: 0 };
      for (const [index, drawType] of SWEEP_DRAW_TYPES.entries()) {
        for (const seed of [1, 2, 3, 4]) {
          const random = rng(1000 * index + seed);
          if (!generate(drawType, eventType, seed)) continue;
          for (let step = 0; step < 9; step++) play(random);
          const standing = structuredClone(record());
          for (const matchUp of matchUps().filter(decided)) {
            engine.setState(structuredClone(standing));
            const { said, done, at } = asked(matchUp);
            // a carried exit is changed where it was entered: no later result holds it, and nothing is said of one
            if (done.code === CANNOT_CHANGE_OUTCOME.code) {
              expect(said, at).toEqual({ offered: false, code: undefined, blockedBy: undefined });
              continue;
            }
            expect(said, `${drawType} ${seed}: ${at}`).toEqual(done);
            if (said.offered) counts.offered += 1;
            if (said.blockedBy) counts.blocked += 1;
          }
        }
      }
      expect(counts.offered).toBeGreaterThan(50);
      expect(counts.blocked).toBeGreaterThan(20);
    },
  );
});

it('names the later result that holds a clear, and nothing where the clear is offered', () => {
  generate(SINGLE_ELIMINATION, SINGLES, 1);
  const at = (round: number, position: number) =>
    matchUps().find(({ roundNumber, roundPosition }) => roundNumber === round && roundPosition === position)!;
  for (const [round, position] of [
    [1, 1],
    [1, 2],
    [2, 1],
  ])
    engine.setMatchUpStatus({ matchUpId: at(round, position).matchUpId, outcome: { winningSide: 1 }, drawId });
  const actions = (round: number, position: number) =>
    engine.matchUpActions({ matchUpId: at(round, position).matchUpId, drawId });
  expect(actions(1, 1).withheldActions).toEqual([
    { context: { blockingMatchUpId: at(2, 1).matchUpId }, code: RESULTS_DOWNSTREAM.code, type: CLEAR_SCORE },
  ]);
  expect(actions(2, 1)).not.toHaveProperty('withheldActions');
});
