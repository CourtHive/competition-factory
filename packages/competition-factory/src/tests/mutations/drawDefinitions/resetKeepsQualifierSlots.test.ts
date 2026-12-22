import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { FEED_IN, MAIN, QUALIFYING, WINNER } from '@Constants/drawDefinitionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * An elimination qualifying structure delivers its winners to the main structure across a WINNER link.
 * The link targets the main round the qualifiers enter: round 1, or a later round, where a qualifier
 * stands opposite a first round BYE or in a position a FEED_IN draw reserves for that round.
 *
 * A reset of the whole draw clears every result and nothing else: each main matchUp holds the
 * drawPositions it held before a result was entered, and the positions the qualifiers hold are kept.
 */

const DRAW_ID = 'qualifierSlotsDraw';

const violations = () => drawInvariants(tournamentEngine.getTournament().tournamentRecord);

const drawDefinition = (): any => tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition;

const mainStructure = (): any => drawDefinition().structures.find((structure: any) => structure.stage === MAIN);

const storedMatchUps = (): any[] => drawDefinition().structures.flatMap((structure: any) => structure.matchUps);

/** the drawPositions each stored main matchUp holds, by round and position */
const mainDrawPositions = () =>
  Object.fromEntries(
    mainStructure().matchUps.map((matchUp: any) => [
      `${matchUp.roundNumber}-${matchUp.roundPosition}`,
      (matchUp.drawPositions ?? []).filter(Boolean),
    ]),
  );

/** what each main position is for: a BYE, a qualifier, or the participant entered directly */
const mainPositions = () =>
  mainStructure().positionAssignments.map(({ drawPosition, bye, qualifier, participantId }: any) => ({
    participantId: qualifier ? undefined : participantId,
    qualifier: !!qualifier,
    bye: !!bye,
    drawPosition,
  }));

/** the qualifier positions held by a main matchUp beyond the given round */
const qualifiersBeyond = (roundNumber: number) => {
  const held = new Set(
    mainStructure()
      .matchUps.filter((matchUp: any) => matchUp.roundNumber > roundNumber)
      .flatMap((matchUp: any) => matchUp.drawPositions ?? []),
  );
  return mainStructure()
    .positionAssignments.filter(({ qualifier, drawPosition }: any) => qualifier && held.has(drawPosition))
    .map(({ drawPosition }: any) => drawPosition);
};

const qualifierParticipantIds = () =>
  mainStructure()
    .positionAssignments.filter(({ qualifier }: any) => qualifier)
    .map(({ participantId }: any) => participantId);

function readyMatchUps(stage: string, roundNumber?: number) {
  const { matchUps }: any = tournamentEngine.allDrawMatchUps({ drawId: DRAW_ID, inContext: true });
  return matchUps.filter(
    (matchUp: any) =>
      matchUp.stage === stage && matchUp.readyToScore && (!roundNumber || matchUp.roundNumber === roundNumber),
  );
}

function play(matchUpId: string) {
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
  const result: any = tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome });
  expect(result.success).toBe(true);
}

function playRounds(stage: string, roundNumbers: number[]) {
  let played = 0;
  for (const roundNumber of roundNumbers) {
    for (const { matchUpId } of readyMatchUps(stage, roundNumber)) {
      play(matchUpId);
      played += 1;
    }
  }
  return played;
}

type Scenario = {
  name: string;
  drawProfile: Record<string, unknown>;
  targetRoundNumbers: number[]; // the main rounds the qualifying links target
  qualifiersCount: number;
  laterRoundQualifiersCount: number; // qualifiers a main matchUp beyond the first round holds before any result
};

const scenarios: Scenario[] = [
  {
    name: 'qualifiers entering the first round',
    drawProfile: {
      drawSize: 16,
      qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }],
    },
    targetRoundNumbers: [1],
    qualifiersCount: 2,
    laterRoundQualifiersCount: 0,
  },
  {
    // each second round qualifier stands opposite a first round BYE, which sends them into round 2
    name: 'qualifiers entering the first and the second round',
    drawProfile: {
      drawSize: 32,
      participantsCount: 24,
      qualifyingProfiles: [
        { roundTarget: 1, structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] },
        { roundTarget: 2, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] },
      ],
    },
    targetRoundNumbers: [1, 2],
    qualifiersCount: 6,
    laterRoundQualifiersCount: 2,
  },
  {
    // the second round holds the positions fed into it, the qualifiers' among them
    name: 'qualifiers entering the second round of a FEED_IN draw',
    drawProfile: {
      drawType: FEED_IN,
      drawSize: 12,
      participantsCount: 10,
      qualifyingProfiles: [{ roundTarget: 2, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }],
    },
    targetRoundNumbers: [2],
    qualifiersCount: 2,
    laterRoundQualifiersCount: 2,
  },
];

it.each(scenarios)('a reset keeps the main positions of $name', (scenario) => {
  const { drawProfile, targetRoundNumbers, qualifiersCount, laterRoundQualifiersCount } = scenario;
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: DRAW_ID }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.error).toBeUndefined();

  // every link into the main structure carries the winners of a qualifying round
  const { structureId } = mainStructure();
  const links = drawDefinition().links.filter((link: any) => link.target.structureId === structureId);
  expect(links.every((link: any) => link.linkType === WINNER && link.source.structureId !== structureId)).toBe(true);
  expect(links.map((link: any) => link.target.roundNumber).sort()).toEqual(targetRoundNumbers);

  const drawPositionsBefore = mainDrawPositions();
  const positionsBefore = mainPositions();
  const qualifierPositions: number[] = positionsBefore
    .filter(({ qualifier }: any) => qualifier)
    .map(({ drawPosition }: any) => drawPosition);
  expect(qualifierPositions).toHaveLength(qualifiersCount);
  expect(qualifiersBeyond(1)).toHaveLength(laterRoundQualifiersCount);
  expect(violations()).toEqual([]);

  // the qualifying structures are played and their winners take the positions reserved for them
  expect(playRounds(QUALIFYING, [1, 2])).toBeGreaterThan(0);
  const placed: number[] = [];
  for (const targetRoundNumber of targetRoundNumbers) {
    const result: any = tournamentEngine.qualifierProgression({ drawId: DRAW_ID, targetRoundNumber });
    expect(result.success).toBe(true);
    placed.push(...result.assignedParticipants.map(({ drawPosition }: any) => drawPosition));
  }
  expect(placed.sort((a, b) => a - b)).toEqual(qualifierPositions);
  expect(qualifierParticipantIds().every(Boolean)).toBe(true);
  expect(mainDrawPositions()).toEqual(drawPositionsBefore);

  // the main structure is played through its third round: the qualifiers play, and advance where they win
  expect(playRounds(MAIN, [1, 2, 3])).toBeGreaterThan(0);
  expect(qualifiersBeyond(2).length).toBeGreaterThan(0);
  expect(mainDrawPositions()).not.toEqual(drawPositionsBefore);
  expect(violations()).toEqual([]);

  const placedQualifiers = qualifierParticipantIds();
  const result: any = tournamentEngine.resetDrawDefinition({ drawId: DRAW_ID });
  expect(result.success).toBe(true);

  // every result is gone, in both stages
  for (const matchUp of storedMatchUps()) {
    expect(matchUp.winningSide).toBeUndefined();
    expect([BYE, TO_BE_PLAYED]).toContain(matchUp.matchUpStatus);
  }
  // each main matchUp holds what it held before any result, the qualifiers' positions included
  expect(mainDrawPositions()).toEqual(drawPositionsBefore);
  expect(mainPositions()).toEqual(positionsBefore);
  // the reset keeps assignments, so the qualifiers already placed keep their positions
  expect(qualifierParticipantIds()).toEqual(placedQualifiers);
  expect(violations()).toEqual([]);

  // one further result advances its winner one round and nobody else
  const [next] = readyMatchUps(MAIN);
  play(next.matchUpId);
  const winner = Math.min(...next.drawPositions);
  const changed = Object.entries(mainDrawPositions()).filter(
    ([key, drawPositions]) => JSON.stringify(drawPositions) !== JSON.stringify(drawPositionsBefore[key]),
  );
  expect(changed).toHaveLength(1);
  const [[key, drawPositions]] = changed as [string, number[]][];
  expect(key.startsWith(`${next.roundNumber + 1}-`)).toBe(true);
  expect(drawPositions).toEqual([...drawPositionsBefore[key], winner].sort((a, b) => a - b));
  expect(violations()).toEqual([]);
});
