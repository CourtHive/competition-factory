import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { COMPASS, MAIN, OLYMPIC, PLAY_OFF, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

const drawsPolicy = (secondaryStructureStage: any) => ({
  [POLICY_TYPE_DRAWS]: { policyName: 'secondary stage', secondaryStructureStage },
});

function stagesOf(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return Object.fromEntries(
    drawDefinition.structures.map((s: any) => [s.structureName, `${s.stage}:${s.stageSequence}`]),
  );
}

it('gives COMPASS secondary structures PLAY_OFF by default', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'c', drawType: COMPASS, drawSize: 32 }],
    setState: true,
  });
  const stages = stagesOf('c');
  expect(stages.East).toEqual('MAIN:1');
  expect(stages.West).toEqual('PLAY_OFF:2');
  expect(stages.South).toEqual('PLAY_OFF:3');
});

it('makes every COMPASS structure MAIN under secondaryStructureStage: MAIN, keeping the stage sequences', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'c', drawType: COMPASS, drawSize: 32 }],
    policyDefinitions: drawsPolicy(MAIN),
    setState: true,
  });
  expect(stagesOf('c')).toEqual({
    East: 'MAIN:1',
    West: 'MAIN:2',
    North: 'MAIN:2',
    Northeast: 'MAIN:2',
    South: 'MAIN:3',
    Northwest: 'MAIN:3',
    Southwest: 'MAIN:3',
    Southeast: 'MAIN:4',
  });

  // round names carry no stage prefix: MAIN has none
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const west = matchUps.find((m: any) => m.structureName === 'West' && m.roundNumber === 1);
  expect(west.roundName).toEqual('W-R16');
  expect(matchUps.filter((m: any) => m.roundName?.startsWith('P-'))).toEqual([]);
});

it('sets the stage per draw type', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawId: 'c', drawType: COMPASS, drawSize: 16 },
      { drawId: 'o', drawType: OLYMPIC, drawSize: 16 },
    ],
    policyDefinitions: drawsPolicy({ [COMPASS]: MAIN }),
    setState: true,
  });
  expect(stagesOf('c').West).toEqual('MAIN:2');
  expect(stagesOf('o').West).toEqual('PLAY_OFF:2');
});

it('reads a draws policy passed to generateDrawDefinition', () => {
  const eventId = 'e';
  mocksEngine.generateTournamentRecord({
    eventProfiles: [{ eventId, participantsProfile: { participantsCount: 16 } }],
    setState: true,
  });
  const result = tournamentEngine.generateDrawDefinition({
    policyDefinitions: drawsPolicy(MAIN),
    drawType: COMPASS,
    drawSize: 16,
    eventId,
  });
  expect(result.success).toEqual(true);
  const stages = result.drawDefinition.structures.map((s: any) => s.stage);
  expect(stages.every((stage: string) => stage === MAIN)).toEqual(true);
});

it('ignores a stage other than MAIN or PLAY_OFF', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'c', drawType: COMPASS, drawSize: 16 }],
    policyDefinitions: drawsPolicy(QUALIFYING),
    setState: true,
  });
  expect(stagesOf('c').West).toEqual('PLAY_OFF:2');
});

it('counts only the structure that takes entries as the MAIN stage: a COMPASS with qualifying generates', () => {
  // with every structure MAIN, the stage's draw positions once summed East, West, North, ... so all 64 direct entries
  // were admitted beside 4 qualifiers into 64 positions, and generation failed with INSUFFICIENT_DRAW_POSITIONS
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId: 'c',
        drawType: COMPASS,
        drawSize: 64,
        qualifyingProfiles: [{ structureProfiles: [{ qualifyingPositions: 4, seedsCount: 4, drawSize: 16 }] }],
      },
    ],
    policyDefinitions: drawsPolicy(MAIN),
    setState: true,
  });
  expect(result.error).toBeUndefined();

  const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'c' });
  const mainDirect = drawDefinition.entries.filter((e: any) => e.entryStage === MAIN);
  expect(mainDirect.length).toEqual(60);
  expect(stagesOf('c').Qualifying).toEqual('QUALIFYING:1');
  expect(stagesOf('c').West).toEqual('MAIN:2');
});

it('plays a MAIN-stage COMPASS to the end', () => {
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'c', drawType: COMPASS, drawSize: 32 }],
    policyDefinitions: drawsPolicy(MAIN),
    completeAllMatchUps: true,
    setState: true,
  });
  expect(result.error).toBeUndefined();

  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  // East 31, West 15, North and South 7, the four corners 3: the same draw as a PLAY_OFF COMPASS 32
  expect(matchUps.length).toEqual(72);
  expect(matchUps.every((m: any) => m.matchUpStatus === COMPLETED)).toEqual(true);

  // every structure's final has a winner, and the published payload reads as it does for a PLAY_OFF COMPASS
  const { eventData } = tournamentEngine.getEventData({
    eventId: tournamentEngine.getEvent({ drawId: 'c' }).event.eventId,
  });
  expect(eventData.drawsData[0].structures.length).toEqual(8);
  expect(eventData.drawsData[0].structures.every((s: any) => s.stage === MAIN)).toEqual(true);
});

it('keeps PLAY_OFF as the explicit value', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'c', drawType: COMPASS, drawSize: 16 }],
    policyDefinitions: drawsPolicy(PLAY_OFF),
    setState: true,
  });
  expect(stagesOf('c').West).toEqual('PLAY_OFF:2');
});
