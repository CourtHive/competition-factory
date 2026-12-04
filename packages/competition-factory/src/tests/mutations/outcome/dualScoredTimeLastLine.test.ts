import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants and types
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A TEAM dual decided by its lines carries the `scoredTime` of its last scored line: the dual finished when its
 * last line did. An undecided dual keeps the time it was first stamped with. DOMINANT_DUO is decided by two of its
 * three lines, so a third line scored afterwards is a dead rubber that moves the dual's time on.
 */

const drawId = 'd';
const day = '2026-09-12';
const at = (clock: string) => `${day}T${clock}:00.000Z`;

afterEach(() => setClock());

const dualOf = (matchUpId: string) =>
  tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps.find((m) => m.matchUpId === matchUpId)!;

function setup() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const dual = tournamentEngine
    .allTournamentMatchUps({ inContext: true })
    .matchUps.find((m) => m.matchUpType === TEAM && m.roundNumber === 1)!;
  return { dual, lines: dual.tieMatchUps! };
}

function scoreLine(matchUpId: string, clock: string) {
  setClock(at(clock));
  const outcome = { winningSide: 1 };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
  setClock();
}

it('moves a dual to the time of each line scored once it is decided, a dead rubber included', () => {
  const { dual, lines } = setup();

  scoreLine(lines[0].matchUpId, '09:00');
  // undecided: stamped with its first score, as any result is
  expect(dualOf(dual.matchUpId)).toMatchObject({ schedule: { scoredTime: at('09:00') } });
  expect(dualOf(dual.matchUpId).winningSide).toBeUndefined();

  scoreLine(lines[1].matchUpId, '10:00');
  expect(dualOf(dual.matchUpId)).toMatchObject({ winningSide: 1, schedule: { scoredTime: at('10:00') } });

  // the dead rubber: the dual is already decided, and still finished only when this line did
  scoreLine(lines[2].matchUpId, '11:00');
  expect(dualOf(dual.matchUpId)).toMatchObject({ winningSide: 1, schedule: { scoredTime: at('11:00') } });
});

it('follows the latest remaining line when a line score is removed', () => {
  const { dual, lines } = setup();
  scoreLine(lines[0].matchUpId, '09:00');
  scoreLine(lines[1].matchUpId, '10:00');
  scoreLine(lines[2].matchUpId, '11:00');

  const removal = { matchUpId: lines[2].matchUpId, outcome: {}, removeScore: true };
  expect(tournamentEngine.setMatchUpStatus({ drawId, ...removal }).success).toBe(true);
  expect(dualOf(dual.matchUpId)).toMatchObject({ winningSide: 1, schedule: { scoredTime: at('10:00') } });
});

it('keeps the time a line correction does not change', () => {
  const { dual, lines } = setup();
  scoreLine(lines[0].matchUpId, '09:00');
  scoreLine(lines[1].matchUpId, '10:00');

  // the 10:00 line corrected at 12:00 keeps its first time, so the dual keeps it too
  setClock(at('12:00'));
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-4 6-4', winningSide: 1 });
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: lines[1].matchUpId, outcome }).success).toBe(true);
  setClock();
  expect(dualOf(dual.matchUpId)).toMatchObject({ winningSide: 1, schedule: { scoredTime: at('10:00') } });
});
