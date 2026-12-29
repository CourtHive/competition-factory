import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import { decideTeamByLines, teamLineWins } from '@Tests/testHarness/teamByLines';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { BYE, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'advanced-team-line-up';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};

afterEach(() => engine.reset());

const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const at = (roundNumber: number, roundPosition: number) =>
  defined(duals().find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition));

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

/** the players each team has named in the final, by team */
function lineUps() {
  const sides = defined(at(2, 1).sides);
  return Object.fromEntries(
    sides.filter((side) => side.participantId).map((side) => [side.participantId, structuredClone(side.lineUp)]),
  );
}

type Arrival = 'lines' | typeof WALKOVER | typeof DEFAULTED | typeof BYE;
const arrivals: Arrival[] = ['lines', WALKOVER, DEFAULTED, BYE];

/** Both teams reach the final. The team of the first semifinal gets there as named. */
function reachTheFinal(arrival: Arrival, defaultLineUps = true) {
  const participantsCount = arrival === BYE ? 3 : 4;
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, participantsCount, drawId, tieFormat, eventType: TEAM }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (defaultLineUps) attachTeamLineUps(drawId);
  else {
    const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
    expect(engine.attachPolicies({ policyDefinitions }).success).toBe(true);
  }
  const [first, second] = [at(1, 1), at(1, 2)];
  if (arrival === BYE) expect(first.matchUpStatus).toBe(BYE);
  else if (arrival === 'lines') decideTeamByLines({ drawId, matchUpId: first.matchUpId, winningSide: 1 });
  else enter(first.matchUpId, { matchUpStatus: arrival, winningSide: 1 });
  decideTeamByLines({ drawId, matchUpId: second.matchUpId, winningSide: 2 });
  const final = at(2, 1);
  expect(final.sides?.map((side) => !!side.participantId)).toEqual([true, true]);
  expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
  return final;
}

type Score = 'a decided final' | 'one played line' | 'a walkover on the final';
const scores: Score[] = ['a decided final', 'one played line', 'a walkover on the final'];

function score(kind: Score) {
  const { matchUpId } = at(2, 1);
  const [line] = teamLineWins({ drawId, matchUpId, winningSide: 1 });
  if (kind === 'a decided final') decideTeamByLines({ drawId, matchUpId, winningSide: 1 });
  else enter(line.matchUpId, { winningSide: 1 });
  if (kind === 'a walkover on the final') enter(matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
}

type Clear = 'the final' | 'each line' | 'the scorecard';
const clears: Clear[] = ['the final', 'each line', 'the scorecard'];

function clear(kind: Clear) {
  const { matchUpId, tieMatchUps, matchUpStatus } = at(2, 1);
  const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED };
  if (kind === 'the scorecard') {
    const result = engine.resetScorecard({ drawId, matchUpId });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
    return;
  }
  if (kind === 'the final' || matchUpStatus === WALKOVER) enter(matchUpId, cleared);
  if (kind === 'the final') return;
  for (const line of defined(tieMatchUps)) {
    if (line.winningSide || line.matchUpStatus !== TO_BE_PLAYED) enter(line.matchUpId, cleared);
  }
}

/** Clearing an exit entered on the final takes back that exit. A line played beneath it was entered separately. */
function expectNoScore(playedLineStands = false) {
  const final = at(2, 1);
  expect(final.winningSide).toBeUndefined();
  if (playedLineStands) {
    expect(final.matchUpStatus).not.toBe(WALKOVER);
    expect(defined(final.tieMatchUps).filter((line) => line.winningSide)).toHaveLength(1);
    return;
  }
  expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
  for (const line of defined(final.tieMatchUps)) {
    expect(line.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(line.winningSide).toBeUndefined();
  }
}

describe.each(arrivals)('a team that reached the final by %s', (arrival) => {
  describe.each(scores)('with %s', (scored) => {
    it.each(clears)('still has its line-up there after clearing %s', (cleared) => {
      reachTheFinal(arrival);
      score(scored);
      const named = lineUps();
      expect(Object.keys(named)).toHaveLength(2);
      for (const lineUp of Object.values(named)) expect(lineUp).toHaveLength(3);

      clear(cleared);

      expectNoScore(scored === 'a walkover on the final' && cleared === 'the final');
      expect(lineUps()).toStrictEqual(named);
    });
  });
});

describe.each(arrivals)('players a director named for a team that reached the final by %s', (arrival) => {
  it.each(clears)('are still named after clearing %s', (cleared) => {
    const final = reachTheFinal(arrival, false);
    const team = defined(final.sides?.find((side) => side.sideNumber === 1)?.participant);
    const chosen = defined(team.individualParticipantIds).slice(0, 3).reverse();
    defined(final.tieMatchUps).forEach((line, index) => {
      const result = engine.assignTieMatchUpParticipantId({
        tieMatchUpId: line.matchUpId,
        participantId: chosen[index],
        sideNumber: 1,
        drawId,
      });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    });
    const players = () => lineUps()[defined(team.participantId)]?.map((player) => player.participantId);
    expect(players()).toEqual(chosen);

    score('a decided final');
    clear(cleared);

    expectNoScore();
    expect(players()).toEqual(chosen);
  });
});
