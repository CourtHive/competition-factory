import {
  aggregate,
  drawId,
  kinds,
  manualScoring,
  otherTeam,
  partial,
  start,
  step,
  teams,
  tieFormat,
  walkover,
  winFromLines,
  won,
} from './teamOfferWalk';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants and types
import {
  DOUBLE_ELIMINATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  MAIN,
  CONTAINER,
  PLAY_OFF,
  CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import {
  TO_BE_PLAYED,
  DOUBLE_DEFAULT,
  IN_PROGRESS,
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  RETIRED,
} from '@Constants/matchUpStatusConstants';
import { DOUBLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { TieFormat } from '@Types/tournamentTypes';

afterEach(() => {
  engine.reset();
});

const level: TieFormat = {
  collectionDefinitions: [
    { ...tieFormat.collectionDefinitions[0], matchUpCount: 1 },
    { collectionId: 'doubles', collectionName: 'Doubles', matchUpType: DOUBLES, matchUpCount: 1, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 1.5 },
};

const clear = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } } as const;
const progress: MatchUpOutcome = {
  matchUpFormat: FORMAT_STANDARD,
  matchUpStatus: IN_PROGRESS,
  score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] },
};

function manualWin(team: HydratedMatchUp) {
  manualScoring(team);
  step(team, won);
}

for (const [index, kind] of kinds.entries()) {
  const seed = 81 + index;
  it(`${kind} with one team assigned, aggregate and no carry setting`, () => {
    const first = start(kind, { format: aggregate, seed });
    partial(first);
    const lines = defined(first.tieMatchUps);
    step(lines[0], walkover);
    step(lines[1], walkover);
    step(lines[2], { matchUpStatus: DEFAULTED, winningSide: 2 });
    step(lines[2], clear);
    step(lines[2], walkover);
    manualWin(otherTeam(first));
  });

  it(`${kind} with partial line-ups, played, called off and cleared`, () => {
    const first = start(kind, { seed: seed + 10, carry: false });
    partial(first, true);
    const lines = defined(teams().find((m) => m.matchUpId === first.matchUpId)?.tieMatchUps);
    expect(lines.map((m) => m.sides?.filter((s) => s.participantId).length ?? 0)).toEqual([2, 1, 0]);
    const readLine = () => defined(engine.findMatchUp({ drawId, matchUpId: lines[0].matchUpId }).matchUp);
    step(lines[0], progress);
    expect(readLine()).toMatchObject({
      matchUpStatus: IN_PROGRESS,
      score: { sets: [{ side1Score: 2, side2Score: 1 }] },
    });
    step(lines[0], { matchUpStatus: ABANDONED });
    expect(readLine().matchUpStatus).toBe(ABANDONED);
    step(lines[0], clear);
    expect(readLine().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(readLine()).not.toHaveProperty('score');
    step(lines[1], walkover);
    step(lines[2], { matchUpStatus: CANCELLED });
    step(lines[0], won);
    step(otherTeam(first), { matchUpStatus: DOUBLE_DEFAULT });
  });

  it(`${kind} with singles and doubles decided externally after a level finish`, () => {
    const first = start(kind, { seed: seed + 20, attach: true, format: level, carry: true, retirements: true });
    const lines = defined(first.tieMatchUps);
    step(lines[0], won);
    const levelOffers = step(lines[1], { winningSide: 2 });
    const decisions = levelOffers(first).filter((o) => o.score && 'overtime' in o.score);
    expect(decisions.map((o) => o.winningSide)).toEqual([1, 2]);
    const afterDecision = step(first, decisions[index % 2]);
    const after = afterDecision(first);
    expect(after.filter((o) => o.score && 'overtime' in o.score)).toHaveLength(2);
    expect(after.some((o) => o.matchUpStatus === TO_BE_PLAYED)).toBe(true);
    expect.soft(after).toHaveLength(3);
    const other = otherTeam(first);
    step(other, { matchUpStatus: RETIRED, winningSide: 1 });
    step(other, clear);
    manualWin(other);
  });
}

it('plays through the groups, positions the playoff and enters results there', () => {
  start(ROUND_ROBIN_WITH_PLAYOFF, { attach: true, size: 6, groupSize: 3 });
  const groups = teams().filter((m) => m.stage === MAIN);
  expect(groups).toHaveLength(6);
  for (const team of groups) manualWin(team);
  const { drawDefinition } = engine.getEvent({ drawId });
  const { structureId } = defined(drawDefinition?.structures?.find((s) => s.structureType === CONTAINER));
  expect(engine.automatedPlayoffPositioning({ drawId, structureId }).success).toBe(true);
  const playoff = defined(teams().find((m) => m.stage === PLAY_OFF && m.sides?.every((s) => s.participantId)));
  winFromLines(playoff);
  expect(teams().find((m) => m.matchUpId === playoff.matchUpId)?.winningSide).toBe(1);
});

it('plays through both paths and scores the decider', () => {
  start(DOUBLE_ELIMINATION, { attach: true, seed: 1, carry: false });
  // In the final the team that returned from the losing path must win for both to play again.
  for (let i = 0; i < 6; i++) {
    const matches = teams();
    const next = defined(matches.find((m) => m.stage !== PLAY_OFF && m.readyToScore && !m.winningSide));
    const returning = matches
      .filter((m) => m.stage === CONSOLATION && m.winningSide)
      .map((m) => m.sides?.find((s) => s.sideNumber === m.winningSide)?.participantId);
    const winner =
      next.stage === MAIN && next.sides?.find((s) => s.participantId && returning.includes(s.participantId));
    const winningSide = winner ? defined(winner.sideNumber) : 1;
    for (const line of defined(next.tieMatchUps).slice(0, 2)) step(line, { winningSide });
  }
  const decider = defined(teams().find((m) => m.stage === PLAY_OFF && m.readyToScore));
  winFromLines(decider);
  expect(teams().find((m) => m.matchUpId === decider.matchUpId)?.winningSide).toBe(1);
});
