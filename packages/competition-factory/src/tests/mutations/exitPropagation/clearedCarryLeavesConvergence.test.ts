import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * **Clearing an exit takes its loser out of every structure the exit carried them into, and leaves the
 * other carried exit standing.**
 *
 * Census seed 9000352 (OLYMPIC 16/16). `East|1|4` and `East|1|2` are each a WALKOVER (or DEFAULTED); each
 * loser carries the exit into West, where the seat opposite awaits the loser of `East|1|3` or `East|1|1`.
 * Each carried exit is PENDING there: matchUpStatus but no winningSide, and nobody goes on into South.
 *
 * Clearing one origin takes its loser out of West (and of South, which they never reached); the other
 * loser keeps their pending exit. When their awaited opponent arrives, West is decided for the arrival,
 * who advances, and the carrier goes on over the loser link into `South|1|1`, alone there and pending.
 *
 * Without a clear, both arrivals send both carriers into `South|1|1`, where the two carried exits converge
 * into a double exit. Clearing either origin restores the other carrier's pending exit in South.
 */
const drawId = 'cleared-carry';
const FIRST = 4;
const SECOND = 2;

const generate = () => {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: OLYMPIC, drawSize: 16, participantsCount: 16, drawId }],
    nonRandom: 9000352,
    setState: true,
  });
};
const getMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
const findMatchUp = (structureName: string, roundNumber: number, roundPosition: number) =>
  getMatchUps().find(
    (m: any) => m.structureName === structureName && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
  );
const eastFirstRound = (roundPosition: number) => findMatchUp('East', 1, roundPosition);
const holders = (structureName: string) => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures.find((s: any) => s.structureName === structureName);
  return structure.positionAssignments.map((a: any) => a.participantId).filter(Boolean);
};
const inconsistencies = () => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return getDrawInconsistencies({ drawDefinition }).inconsistencies?.map((i: any) => i.issueType) ?? [];
};
const record = (roundPosition: number, outcome: any) =>
  tournamentEngine.setMatchUpStatus({
    matchUpId: eastFirstRound(roundPosition).matchUpId,
    propagateExitStatus: true,
    outcome,
    drawId,
  });

// each exit's West matchUp, and the East matchUp whose loser is the awaited arrival there
const WEST = { [FIRST]: { roundPosition: 2, arrival: 3 }, [SECOND]: { roundPosition: 1, arrival: 1 } };
const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const sideIds = (matchUp: any) => matchUp.sides.map((side: any) => side.participantId);

const CELLS = [WALKOVER, DEFAULTED].flatMap((matchUpStatus) =>
  [FIRST, SECOND].map((cleared) => ({ matchUpStatus, cleared, kept: cleared === FIRST ? SECOND : FIRST })),
);

it.each(CELLS)(
  '$matchUpStatus at East|1|4 and East|1|2, East|1|$cleared cleared while pending',
  ({ matchUpStatus, cleared, kept }) => {
    generate();
    const loserOf = (roundPosition: number) =>
      eastFirstRound(roundPosition).sides.find((side: any) => side.sideNumber === 2).participantId;
    const clearedLoser = loserOf(cleared);
    const keptLoser = loserOf(kept);

    expect(record(FIRST, { matchUpStatus, winningSide: 1 }).success).toEqual(true);
    expect(record(SECOND, { matchUpStatus, winningSide: 1 }).success).toEqual(true);
    // the pending state: each carrier waits in West, opposite an empty seat, and nobody goes on into South
    for (const [roundPosition, carrier] of [
      [cleared, clearedLoser],
      [kept, keptLoser],
    ]) {
      const west = findMatchUp('West', 1, WEST[roundPosition].roundPosition);
      expect(west.matchUpStatus).toEqual(matchUpStatus);
      expect(west.winningSide).toBeUndefined();
      expect(sideIds(west)).toEqual([undefined, carrier]);
    }
    expect(holders('South')).toEqual([]);

    expect(record(cleared, CLEAR).success).toEqual(true);
    expect(holders('West')).not.toContain(clearedLoser);
    expect(holders('South')).not.toContain(clearedLoser);
    const keptWest = () => findMatchUp('West', 1, WEST[kept].roundPosition);
    expect(keptWest()).toMatchObject({ matchUpStatus });
    expect(keptWest().winningSide).toBeUndefined();
    expect(inconsistencies()).toEqual([]);

    // the awaited participant arrives: West is decided for them, and the carrier goes on into South, pending
    expect(record(WEST[kept].arrival, { winningSide: 1 }).success).toEqual(true);
    expect(keptWest()).toMatchObject({ matchUpStatus, winningSide: 1 });
    expect(holders('South')).toEqual([keptLoser]);
    const south = findMatchUp('South', 1, 1);
    expect(south.matchUpStatus).toEqual(matchUpStatus);
    expect(south.winningSide).toBeUndefined();
    expect(sideIds(south).filter(Boolean)).toEqual([keptLoser]);
    expect(inconsistencies()).toEqual([]);
  },
);

it.each(CELLS)(
  '$matchUpStatus at East|1|4 and East|1|2, both arrivals converge in South, East|1|$cleared withdrawn',
  ({ matchUpStatus, cleared, kept }) => {
    generate();
    expect(record(FIRST, { matchUpStatus, winningSide: 1 }).success).toEqual(true);
    expect(record(SECOND, { matchUpStatus, winningSide: 1 }).success).toEqual(true);
    expect(record(WEST[FIRST].arrival, { winningSide: 1 }).success).toEqual(true);
    expect(record(WEST[SECOND].arrival, { winningSide: 1 }).success).toEqual(true);

    const south = findMatchUp('South', 1, 1);
    expect(south.matchUpStatus).toEqual(matchUpStatus === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT);
    expect(south.winningSide).toBeUndefined();
    const sources = Object.values(south.sideExitProvenance ?? {}).map((entry: any) => entry.sourceMatchUpId);
    const westIds = [FIRST, SECOND].map((rp) => findMatchUp('West', 1, WEST[rp].roundPosition).matchUpId);
    expect(sources.toSorted()).toEqual(westIds.toSorted());
    expect(inconsistencies()).toEqual([]);

    const removed = eastFirstRound(cleared).sides.find((side: any) => side.sideNumber === 2).participantId;
    const survivor = eastFirstRound(kept).sides.find((side: any) => side.sideNumber === 2).participantId;
    expect(record(cleared, CLEAR).success).toBe(true);
    expect(holders('West')).not.toContain(removed);
    expect(holders('South')).toEqual([survivor]);
    const restored = findMatchUp('South', 1, 1);
    expect(restored.matchUpStatus).toBe(matchUpStatus);
    expect(restored.winningSide).toBeUndefined();
    expect(Object.values(restored.sideExitProvenance ?? {}).map((entry: any) => entry.sourceMatchUpId)).toEqual([
      findMatchUp('West', 1, WEST[kept].roundPosition).matchUpId,
    ]);
    expect(findMatchUp('West', 1, WEST[kept].roundPosition)).toMatchObject({ matchUpStatus, winningSide: 1 });
    expect(inconsistencies()).toEqual([]);
    expect(record(kept, CLEAR).success).toBe(true);
    expect(holders('South')).toEqual([]);
    expect(inconsistencies()).toEqual([]);
  },
);
