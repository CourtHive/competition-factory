import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants and types
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * A dual decided by its lines carries its winner's line-up into the next dual. Correcting the winning lines
 * or entering a walkover puts the other team there, and the first team's line-up leaves with it. A team already waiting keeps its own,
 * on whichever side the correction leaves it.
 */
const drawId = 'corrected-duals';

let teamOf: Map<string, string>;

function generate(drawType: string, participantsCount = 8) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
        eventType: TEAM,
        drawSize: 8,
        participantsCount,
        drawType,
        drawId,
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
  const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM] } });
  teamOf = new Map(
    participants.flatMap(({ individualParticipantIds, participantId }: any) =>
      individualParticipantIds.map((id: string) => [id, participantId]),
    ),
  );
}

const duals = (): HydratedMatchUp[] =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter(({ matchUpType }: HydratedMatchUp) => matchUpType === TEAM);

const dualAt = (structureName: string, roundNumber: number, roundPosition: number) =>
  duals().find(
    (dual) =>
      dual.structureName === structureName && dual.roundNumber === roundNumber && dual.roundPosition === roundPosition,
  ) as HydratedMatchUp;

const setResult = (matchUpId: string, outcome: any) =>
  expect(playFixtureResult({ matchUpId, outcome, drawId }).success).toEqual(true);

const winLines = (dual: HydratedMatchUp, winningSide: number) =>
  dual.tieMatchUps?.forEach(({ matchUpId }) => setResult(matchUpId, { winningSide }));

/** the team each side's line-up names, beside the team the side holds */
const sidesOf = (dual: HydratedMatchUp) =>
  (dual.sides ?? []).map(({ participantId, lineUp }) => ({
    named: [...new Set(lineUp?.map((assignment) => teamOf.get(assignment.participantId as string)))],
    participantId,
  }));

/** every line-up held names the team on its side */
function expectOwnLineUps() {
  for (const dual of duals())
    for (const { participantId, named } of sidesOf(dual)) if (named.length) expect(named).toEqual([participantId]);
}

const draws = [SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, COMPASS];
const corrections = [
  ['a winner', { winningSide: 2 }],
  ['a walkover', { matchUpStatus: WALKOVER, winningSide: 2 }],
] as const;
const opposite = ['undecided', 'decided', DOUBLE_WALKOVER];

it.each(
  draws.flatMap((drawType) =>
    corrections.flatMap(([name, outcome]) => opposite.map((other) => ({ drawType, name, outcome, other }))),
  ),
)('$drawType: a dual corrected to $name, the dual opposite $other', ({ drawType, outcome, other }) => {
  generate(drawType);
  const structureName = duals()[0].structureName as string;
  const first = dualAt(structureName, 1, 1);
  winLines(first, 1);
  if (other === 'decided') winLines(dualAt(structureName, 1, 2), 1);
  if (other === DOUBLE_WALKOVER) setResult(dualAt(structureName, 1, 2).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  const [winner, loser] = (first.sides ?? []).map(({ participantId }) => participantId);

  // CONTROL: the first winner stands in the next dual with its line-up
  expect(sidesOf(dualAt(structureName, 2, 1))).toContainEqual({ participantId: winner, named: [winner] });

  setResult(first.matchUpId, outcome);
  expect(sidesOf(dualAt(structureName, 2, 1)).map(({ participantId }) => participantId)).toContain(loser);
  expectOwnLineUps();
});

it('a correction that moves the waiting team to the other side moves its line-up, and its players still win for it', () => {
  generate(FEED_IN_CHAMPIONSHIP);
  for (const roundPosition of [1, 2, 3, 4]) winLines(dualAt('Main', 1, roundPosition), 1);
  for (const roundPosition of [1, 2]) winLines(dualAt('Main', 2, roundPosition), 1);
  for (const roundPosition of [1, 2]) winLines(dualAt('Consolation', 1, roundPosition), 1);
  winLines(dualAt('Consolation', 2, 1), 2);
  winLines(dualAt('Consolation', 2, 2), 1);

  const before = dualAt('Consolation', 3, 1);
  const waiting = before.sides?.[0].participantId as string;
  expectOwnLineUps();

  setResult(dualAt('Consolation', 2, 1).matchUpId, { winningSide: 1 });
  const after = dualAt('Consolation', 3, 1);
  // CONTROL: one position written in place of another, and the waiting team is on the other side
  expect(after.drawPositions).toHaveLength(2);
  expect(after.sides?.[1].participantId).toEqual(waiting);
  expectOwnLineUps();
  expect(sidesOf(after)).toContainEqual({ participantId: waiting, named: [waiting] });

  for (const { matchUpId, sides } of after.tieMatchUps ?? []) {
    const side = sides?.find(({ participant }: any) =>
      [participant?.participantId, ...(participant?.individualParticipantIds ?? [])].some(
        (id) => teamOf.get(id) === waiting,
      ),
    );
    setResult(matchUpId, { winningSide: side?.sideNumber });
  }
  const decided = dualAt('Consolation', 3, 1);
  expect(decided.sides?.find(({ sideNumber }) => sideNumber === decided.winningSide)?.participantId).toEqual(waiting);
});

/** plays every dual that is ready, won on its lines by side 1, until none is left or the one named is reached */
function playUntil(roundNumber: number) {
  const reached = () => dualAt('Main', roundNumber, 1);
  for (let played = 0; played < 20; played += 1) {
    const ready = duals().find(
      ({ winningSide, matchUpId, sides }) =>
        !winningSide && matchUpId !== reached().matchUpId && sides?.every((side) => side.participantId),
    );
    if (!ready) break;
    winLines(ready, 1);
  }
  return reached();
}

it.each([
  ['two teams, the loser back through BYEs', 2, 3, () => dualAt('Main', 4, 1)],
  ['a full draw', 8, 4, () => dualAt('Decider', 1, 1)],
] as const)('%s: a corrected final leaves both line-ups in the dual both go on to', (_, teams, roundNumber, next) => {
  generate(DOUBLE_ELIMINATION, teams);
  const { matchUpId } = playUntil(roundNumber);
  // With just two teams both advance through BYEs. A win on lines leaves
  // only the winner's line-up in the next dual, even on a fresh draw.
  const decide = (winningSide: number) => {
    if (teams === 2) {
      expect(enterManualWinner({ drawId, matchUpId, outcome: { winningSide } }).success).toEqual(true);
    } else {
      setResult(matchUpId, { winningSide });
    }
  };
  decide(2);
  // CONTROL: the loser has another dual, so both go on
  expect(sidesOf(next()).every(({ participantId }) => participantId)).toEqual(true);
  decide(1);
  expectOwnLineUps();
  if (teams === 2) expect(sidesOf(next()).map(({ named }) => named.length)).toEqual([1, 1]);
});
