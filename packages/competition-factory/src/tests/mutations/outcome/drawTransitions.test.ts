import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { walks } from '@Tests/testHarness/outcome/drawTransitions';
import { getTournamentRecords } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';
import {
  CONTAINER,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
  PLAYOFF,
  SINGLE_ELIMINATION,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

const drawId = 'forward-seats';
const structureOptions = {
  groupSize: 4,
  playoffGroups: [
    { finishingPositions: [1, 2], structureName: 'Gold', drawType: PLAYOFF },
    { finishingPositions: [3, 4], structureName: 'Silver', drawType: PLAYOFF },
  ],
};

function ready(record: Tournament) {
  const draw = record.events![0].drawDefinitions![0];
  return draw
    .structures!.flatMap((parent) => (parent.structureType === CONTAINER ? parent.structures : [parent]))
    .flatMap((s) => {
      if (s.structureType === CONTAINER) return [];
      const occupied = new Set(s.positionAssignments?.filter((a) => a.participantId).map((a) => a.drawPosition));
      return (s.matchUps ?? []).filter(
        (m) =>
          !m.winningSide &&
          (!m.matchUpStatus || m.matchUpStatus === TO_BE_PLAYED) &&
          m.drawPositions?.filter((p) => occupied.has(p)).length === 2,
      );
    });
}

function checked() {
  const stored = Object.values(getTournamentRecords())[0] as Tournament;
  expect(drawInvariants(stored)).toEqual([]);
  return stored;
}

// Execute each walk in full. Refusals, early stops and a successful empty playoff placement must
// fail independently of the invariant checks.
it.each(walks)('checks stored arrivals in %s %i/%i, %s', (drawType, drawSize, participantsCount, order, expected) => {
  const groups = drawType === ROUND_ROBIN_WITH_PLAYOFF;
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize, participantsCount, ...(groups ? { structureOptions } : {}) }],
    nonRandom: 400101,
    setState: true,
  });
  expect(result.success).toBe(true);
  let stored = checked();
  let placed = false;
  for (let i = 0; i < expected; i++) {
    const options = ready(stored);
    if (order === 'depth') options.sort((a, b) => (b.roundNumber ?? 0) - (a.roundNumber ?? 0));
    const next = order === 'rev' ? options.at(-1) : options[0];
    if (!next && groups && !placed) {
      const structures = stored.events![0].drawDefinitions![0].structures!;
      const structureId = structures.find((s) => s.structureType === CONTAINER)!.structureId;
      const placement = engine.automatedPlayoffPositioning({ drawId, structureId, random: () => 0.314159 });
      stored = checked();
      expect(placement.success).toBe(true);
      expect(ready(stored)).not.toHaveLength(0);
      placed = true;
    } else {
      expect(next).toBeDefined();
      const status = engine.setMatchUpStatus({
        drawId,
        matchUpId: next!.matchUpId,
        outcome: { winningSide: order === 'rev' ? 2 : 1 },
      });
      stored = checked();
      expect(status.success).toBe(true);
    }
  }
  expect(placed).toBe(groups);
  expect(ready(stored)).toHaveLength(0);
});

// A declined consolation is recorded on the BYE. The losing player is no longer owed a seat.
describe.each([
  {
    seed: 16,
    drawType: FEED_IN_CHAMPIONSHIP,
    drawSize: 8,
    participantsCount: 7,
    source: 'Main',
    roundPosition: 4,
    receiving: 'Consolation',
    drawPosition: 7,
    outcome: {
      winningSide: 1,
      matchUpStatus: RETIRED,
      sideStatusCodes: { 2: 'RJ' },
      score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 2, winningSide: 1 }] },
    },
  },
  {
    seed: 32,
    drawType: OLYMPIC,
    drawSize: 32,
    participantsCount: 29,
    source: 'East',
    roundPosition: 6,
    receiving: 'West',
    drawPosition: 6,
    outcome: { winningSide: 2, matchUpStatus: DEFAULTED, sideStatusCodes: { 1: 'DM' } },
  },
])(
  '$drawType declined consolation',
  ({ seed, drawType, drawSize, participantsCount, source, roundPosition, receiving, drawPosition, outcome }) => {
    it('accepts only the declining player and their source on this disabled BYE', () => {
      const raw = () => Object.values(getTournamentRecords())[0] as Tournament;
      const structure = (name: string, stored = raw()) => {
        const s = stored.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
        if (!s || s.structureType === CONTAINER) throw Error(name);
        return s;
      };
      const seat = (stored = raw()) =>
        structure(receiving, stored).positionAssignments!.find((a) => a.drawPosition === drawPosition)!;
      const generated = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawId, drawType, drawSize, participantsCount }],
        nonRandom: seed,
        setState: true,
      });
      expect(generated.success).toBe(true);
      checked();
      const matchUpId = structure(source).matchUps!.find(
        (m) => m.roundNumber === 1 && m.roundPosition === roundPosition,
      )!.matchUpId;
      const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: false });
      expect(result.success).toBe(true);
      const before = structuredClone(checked());
      const participantId = seat().participantId;
      expect(participantId).toBeTruthy();
      const removed = engine.removeDrawPositionAssignment({
        drawId,
        structureId: structure(receiving).structureId,
        drawPosition,
        replaceWithBye: true,
      });
      expect(removed.success).toBe(true);
      expect(drawInvariants(raw(), before)).toEqual([]);
      expect(seat()).toMatchObject({
        bye: true,
        disableLinks: true,
        declinedParticipantId: participantId,
        declinedMatchUpId: matchUpId,
      });
      expect(seat().participantId).toBeUndefined();
      for (const change of [
        { declinedParticipantId: 'other player' },
        { declinedMatchUpId: 'other match' },
        { disableLinks: false },
        { bye: false },
      ]) {
        const edited = structuredClone(raw());
        Object.assign(seat(edited), change);
        expect(drawInvariants(edited, before)).toContainEqual(
          expect.objectContaining({ rule: 'loser-seat', matchUpId }),
        );
      }
    });
  },
);

// A later round depends on position even if the stored pointer is absent or was copied from a different match.
it('checks the winning position in the correct semifinal without relying on the saved ID', () => {
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: SINGLE_ELIMINATION, drawSize: 8 }],
    nonRandom: 400101,
    setState: true,
  });
  expect(generated.success).toBe(true);
  const copy = structuredClone(checked());
  const structure = copy.events![0].drawDefinitions![0].structures![0];
  if (structure.structureType === CONTAINER) throw Error('unexpected container');
  const find = (round: number, position: number) =>
    structure.matchUps!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  const source = find(1, 4);
  const destination = find(2, 2);
  const other = find(2, 1);
  expect(source.winnerMatchUpId).toBe(destination.matchUpId);
  source.matchUpStatus = WALKOVER;
  source.winningSide = 2;
  delete source.winnerMatchUpId;
  const winner = source.drawPositions![1];
  expect(winner).toBeTruthy();
  const missing = expect.objectContaining({ rule: 'winner-seat', matchUpId: source.matchUpId, sideNumber: 2 });
  expect(drawInvariants(copy)).toEqual([missing]);
  source.winnerMatchUpId = other.matchUpId;
  other.drawPositions = [1, winner];
  // The manufactured seat for position 1 also advanced a player from an undecided quarterfinal.
  expect(drawInvariants(copy)).toEqual([
    expect.objectContaining({ rule: 'advanced-without-winner', matchUpId: find(1, 1).matchUpId, sideNumber: 1 }),
    missing,
  ]);
  delete source.winnerMatchUpId;
  other.drawPositions = [];
  destination.drawPositions = [winner];
  expect(drawInvariants(copy)).toEqual([]);
});

it('waits on the reserved feed in an equal-sized round and checks the advance once the feed arrives', () => {
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8 }],
    nonRandom: 400101,
    setState: true,
  });
  expect(generated.success).toBe(true);
  const copy = structuredClone(checked());
  const structure = copy.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Consolation');
  if (!structure || structure.structureType === CONTAINER) throw Error('expected consolation');
  const source = structure.matchUps!.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  const next = structure.matchUps!.find((m) => m.roundNumber === 2 && m.roundPosition === 2)!;
  expect(source.winnerMatchUpId).toBe(next.matchUpId);
  const seat = (p?: number) => structure.positionAssignments!.find((a) => a.drawPosition === p)!;
  const winner = source.drawPositions![1];
  seat(winner).participantId = 'winner';
  source.matchUpStatus = WALKOVER;
  source.winningSide = 2;
  delete source.winnerMatchUpId;
  expect(next.drawPositions).toHaveLength(1);
  const fed = next.drawPositions![0];
  expect(seat(fed).participantId).toBeUndefined();
  expect(drawInvariants(copy)).toEqual([]);
  source.winnerMatchUpId = next.matchUpId;
  expect(drawInvariants(copy)).toEqual([]);
  delete source.winnerMatchUpId;
  seat(fed).participantId = 'arrival';
  expect(drawInvariants(copy)).toEqual([expect.objectContaining({ rule: 'winner-seat', matchUpId: source.matchUpId })]);
  next.drawPositions = [fed, winner];
  expect(drawInvariants(copy)).toEqual([]);
});

// The exit on the other side awards a lone player the match. Their seat in the next
// round is independent evidence of who won, even on a partially linked saved draw.
it('requires the beneficiary of a standing default to be named when they have advanced', () => {
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 13 }],
    nonRandom: 20733977,
    setState: true,
  });
  expect(generated.success).toBe(true);
  const copy = structuredClone(checked());
  const structure = copy.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Consolation');
  if (!structure || structure.structureType === CONTAINER) throw Error('expected consolation');
  const source = structure.matchUps!.find((m) => m.roundNumber === 3 && m.roundPosition === 2)!;
  const next = structure.matchUps!.find((m) => m.roundNumber === 4 && m.roundPosition === 2)!;
  expect(source.winnerMatchUpId).toBe(next.matchUpId);
  structure.positionAssignments!.find((a) => a.drawPosition === 13)!.participantId = 'beneficiary';
  const feeder = structure.matchUps!.find((m) => m.roundNumber === 2 && m.roundPosition === 4)!;
  feeder.matchUpStatus = WALKOVER;
  feeder.winningSide = 2;
  source.drawPositions = [13];
  source.matchUpStatus = DEFAULTED;
  next.drawPositions = [2];
  expect(drawInvariants(copy)).toEqual([]);
  next.drawPositions.push(13);
  const missing = expect.objectContaining({
    rule: 'advanced-without-winner',
    matchUpId: source.matchUpId,
    sideNumber: 2,
  });
  expect(drawInvariants(copy)).toEqual([missing]);
  delete source.winnerMatchUpId;
  expect(drawInvariants(copy)).toEqual([missing]);
  source.winningSide = 2;
  expect(drawInvariants(copy)).toEqual([]);
});
