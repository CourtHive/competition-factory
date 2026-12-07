import { generateRoundRobinPairings } from '@Generators/drawDefinitions/drawTypes/adHoc/roundRobinPairing/generateRoundRobinPairings';
import { pairingHash } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/generateCandidate';
import { getSideRatings } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getSideRatings';
import { getEncounters } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getEncounters';
import { drawMatic } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/drawMatic';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { createSeededRandom } from '@Tools/prng';
import { describe, expect, it } from 'vitest';

// constants
import { DUPLICATE_VALUE, INVALID_DRAW_DEFINITION, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { AD_HOC, QUALIFYING, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { REMOVE_PARTICIPANT } from '@Constants/matchUpActionConstants';
import { ELO } from '@Constants/ratingConstants';

const DRAW_ID = 'did';
const EVENT_ID = 'eid';

function adHocDraw({ count, idPrefix = 'P' }: { count: number; idPrefix?: string }) {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: count, idPrefix }, setState: true });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);
  tournamentEngine.addEvent({ event: { eventName: 'E', eventId: EVENT_ID } });
  tournamentEngine.addEventEntries({ eventId: EVENT_ID, participantIds });
  let result: any = tournamentEngine.generateDrawDefinition({
    drawSize: count,
    eventId: EVENT_ID,
    drawType: AD_HOC,
    drawId: DRAW_ID,
  });
  expect(result.error).toBeUndefined();
  result = tournamentEngine.addDrawDefinition({ eventId: EVENT_ID, drawDefinition: result.drawDefinition });
  expect(result.error).toBeUndefined();
  return { participantIds: [...participantIds].sort((a, b) => a.localeCompare(b)) };
}

function storedDraw() {
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
  const drawDefinition = tournamentRecord.events[0].drawDefinitions[0];
  return { tournamentRecord, drawDefinition, structure: drawDefinition.structures[0] };
}

// generates and stores ad hoc rounds
function addRounds(params: any = {}) {
  let result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, ...params });
  expect(result.error).toBeUndefined();
  const { matchUps } = result;
  const { structureId } = storedDraw().structure;
  result = tournamentEngine.addAdHocMatchUps({ drawId: DRAW_ID, structureId, matchUps });
  expect(result.error).toBeUndefined();
  return { matchUps };
}

const sideIds = (matchUp: any) => matchUp.sides.map((side: any) => side.participantId);

describe('pair keys hold any entrant ID', () => {
  it('pairs entrants whose IDs contain a pipe as two-player matches of entrants', () => {
    const { participantIds } = adHocDraw({ count: 4, idPrefix: 'P|x' });
    expect(participantIds.every((id) => id.includes('|'))).toEqual(true);

    let result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, generateMatchUps: false });
    expect(result.error).toBeUndefined();
    const pairings = result.roundResults[0].participantIdPairings.map((pairing: any) => pairing.participantIds);
    expect(pairings.length).toEqual(2);
    for (const pairing of pairings) {
      expect(pairing.length).toEqual(2);
      expect(pairing.every((id: string) => participantIds.includes(id))).toEqual(true);
    }
    expect(pairings.flat().sort((a: string, b: string) => a.localeCompare(b))).toEqual(participantIds);

    result = tournamentEngine.drawMatic({ drawId: DRAW_ID });
    expect(result.error).toBeUndefined();
    expect(result.matchUps.length).toEqual(2);
  });

  it('keeps pairs distinct when a joined pair of IDs could read as another pair', () => {
    // 'a|b' with 'c' and 'a' with 'b|c' join to the same text
    expect(pairingHash('a|b', 'c')).not.toEqual(pairingHash('a', 'b|c'));
    expect(pairingHash('a', 'b')).toEqual(pairingHash('b', 'a'));
  });
});

describe('minimizeDelta', () => {
  it('pairs by the candidate with the smallest largest rating gap', () => {
    const { participantIds } = adHocDraw({ count: 6 });
    const values = [10, 21, 7, 5, 13, 22];
    const adHocRatings = Object.fromEntries(participantIds.map((id, i) => [id, values[i]]));
    const largestGap = (pairings: any[]) =>
      Math.max(...pairings.map(({ participantIds: [a, b] }) => Math.abs(adHocRatings[a] - adHocRatings[b])));

    for (const seed of [1, 2, 3]) {
      const result: any = tournamentEngine.drawMatic({
        random: createSeededRandom(seed),
        minimizeDelta: true,
        drawId: DRAW_ID,
        roundsCount: 2,
        adHocRatings,
      });
      expect(result.error).toBeUndefined();
      for (const roundResult of result.roundResults) {
        const { deltaCandidate } = roundResult;
        expect(largestGap(roundResult.participantIdPairings)).toEqual(deltaCandidate.maxDelta);
        expect(roundResult.maxDelta).toEqual(deltaCandidate.maxDelta);
      }
    }
  });
});

describe('ad hoc deletion re-tallies only for a deleted scored match', () => {
  it('leaves the roster alone when the deleted match is unscored and another is completed', () => {
    adHocDraw({ count: 6 });
    const [completed, unscored] = addRounds().matchUps;
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    let result: any = tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId: completed.matchUpId, outcome });
    expect(result.error).toBeUndefined();

    // a subOrder stored on an entrant who has not played; a re-tally clears an untied entrant's subOrder
    const { tournamentRecord, structure } = storedDraw();
    const idle = structure.positionAssignments.find(
      (assignment: any) =>
        !sideIds(completed).includes(assignment.participantId) && !sideIds(unscored).includes(assignment.participantId),
    );
    idle.subOrder = 2;
    tournamentEngine.setState(tournamentRecord);

    result = tournamentEngine.deleteAdHocMatchUps({
      structureId: structure.structureId,
      matchUpIds: [unscored.matchUpId],
      removeCompleted: true,
      drawId: DRAW_ID,
    });
    expect(result.error).toBeUndefined();
    expect(result.deletedMatchUpsCount).toEqual(1);

    const after = storedDraw().structure;
    expect(after.matchUps.length).toEqual(2);
    const idleAfter = after.positionAssignments.find((a: any) => a.participantId === idle.participantId);
    expect(idleAfter.subOrder).toEqual(2);
  });
});

describe('ELO of zero', () => {
  it('pairs a zero ELO as zero, not as the default rating', () => {
    const { participantIds } = adHocDraw({ count: 4 });
    const [a, b, c, d] = participantIds;
    const adHocRatings = { [a]: 0, [b]: 1500, [c]: 1600, [d]: 1600 };
    const result: any = tournamentEngine.drawMatic({
      generateMatchUps: false,
      scaleName: ELO,
      drawId: DRAW_ID,
      adHocRatings,
    });
    expect(result.error).toBeUndefined();
    // 0 v 1500 and 1600 v 1600 is the closest round; read as 1500, the zero would leave every gap at 0 or 100
    expect(result.roundResults[0].maxDelta).toEqual(1500);
  });

  it('reads a zero ELO scale item as zero', () => {
    const adHocRatings: any = { a: { scaleValue: 0 }, b: 0, c: { scaleValue: 1600 } };
    expect(getSideRatings({ adHocRatings, scaleName: ELO, pairing: pairingHash('a', 'b') })).toEqual([0, 0]);
    expect(getSideRatings({ adHocRatings, scaleName: ELO, pairing: pairingHash('a', 'c') })).toEqual([0, 1600]);
    // an unrated entrant still takes the default
    expect(getSideRatings({ adHocRatings, scaleName: ELO, pairing: pairingHash('c', 'z') })).toEqual([1600, 1500]);
  });
});

describe('automatic ad hoc structure selection', () => {
  it('finds a sole qualifying ad hoc structure without its ID', () => {
    adHocDraw({ count: 4 });
    const { tournamentRecord, structure } = storedDraw();
    structure.stage = QUALIFYING;
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, structureId: structure.structureId });
    expect(result.error).toBeUndefined();

    tournamentEngine.setState(tournamentRecord);
    result = tournamentEngine.drawMatic({ drawId: DRAW_ID });
    expect(result.error).toBeUndefined();
    expect(result.matchUps.length).toEqual(2);
  });
});

describe('round robin pairing refuses a repeated entrant', () => {
  it('refuses a repeated entrant ID directly', () => {
    const result: any = generateRoundRobinPairings({ participantIds: ['a', 'b', 'a', 'c'] });
    expect(result.error).toEqual(DUPLICATE_VALUE);
    expect(result.rounds).toBeUndefined();
  });

  it('refuses a repeated entrant ID through ad hoc round generation and writes nothing', () => {
    const { participantIds } = adHocDraw({ count: 4 });
    const [a, b, c] = participantIds;
    const requested = [a, b, a, c];
    const result: any = tournamentEngine.generateAdHocRounds({
      pairingProfile: { shape: ROUND_ROBIN },
      participantIds: requested,
      drawId: DRAW_ID,
    });
    expect(result.error).toEqual(DUPLICATE_VALUE);
    expect(requested).toEqual([a, b, a, c]);
    expect(storedDraw().structure.matchUps ?? []).toEqual([]);
  });
});

describe('class B guards', () => {
  it('refuses a null draw without a structure ID', () => {
    let result: any;
    expect(() => (result = drawMatic({ drawDefinition: null } as any))).not.toThrow();
    expect(result.error).toEqual(INVALID_DRAW_DEFINITION);
  });

  it('generates a round when a stored match omits its sides', () => {
    adHocDraw({ count: 4 });
    addRounds();
    const { tournamentRecord, structure } = storedDraw();
    delete structure.matchUps[0].sides;
    tournamentEngine.setState(tournamentRecord);

    const result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID });
    expect(result.error).toBeUndefined();
    expect(result.matchUps.length).toEqual(2);
  });

  it('counts no encounter for a side without a participant', () => {
    const matchUps: any[] = [
      { matchUpId: 'm1', sides: [{ sideNumber: 1, participantId: 'a' }, { sideNumber: 2 }] },
      { matchUpId: 'm2' },
      {
        matchUpId: 'm3',
        sides: [
          { sideNumber: 1, participantId: 'a' },
          { sideNumber: 2, participantId: 'b' },
        ],
      },
    ];
    expect(getEncounters({ matchUps }).encounters).toEqual([pairingHash('a', 'b')]);
  });

  it('adds a match to a stored structure that omits matchUps', () => {
    adHocDraw({ count: 4 });
    const { tournamentRecord, structure } = storedDraw();
    let result: any = tournamentEngine.generateAdHocMatchUps({ drawId: DRAW_ID, newRound: true, matchUpsCount: 1 });
    expect(result.error).toBeUndefined();
    const { matchUps } = result;
    delete structure.matchUps;
    tournamentEngine.setState(tournamentRecord);

    result = tournamentEngine.addAdHocMatchUps({ drawId: DRAW_ID, structureId: structure.structureId, matchUps });
    expect(result.error).toBeUndefined();
    expect(storedDraw().structure.matchUps.length).toEqual(1);
  });

  it('deletes by round in a stored structure that omits matchUps as it does with an empty list', () => {
    adHocDraw({ count: 4 });
    const { tournamentRecord, structure } = storedDraw();
    delete structure.matchUps;
    tournamentEngine.setState(tournamentRecord);

    let result: any;
    const params = { drawId: DRAW_ID, structureId: structure.structureId, roundNumbers: [1] };
    expect(() => (result = tournamentEngine.deleteAdHocMatchUps(params))).not.toThrow();
    expect(result.error).toBeUndefined();
    expect(result.deletedMatchUpsCount).toEqual(0);
  });

  it('offers actions on a match when a match in another round omits its sides', () => {
    adHocDraw({ count: 4 });
    const target = addRounds({ roundsCount: 2 }).matchUps.find((matchUp: any) => matchUp.roundNumber === 1);
    const { tournamentRecord, structure } = storedDraw();
    delete structure.matchUps.find((matchUp: any) => matchUp.roundNumber === 2).sides;
    tournamentEngine.setState(tournamentRecord);

    let result: any;
    expect(
      () => (result = tournamentEngine.matchUpActions({ drawId: DRAW_ID, matchUpId: target.matchUpId, sideNumber: 1 })),
    ).not.toThrow();
    expect(result.error).toBeUndefined();
    expect(result.validActions.map((action: any) => action.type)).toContain(REMOVE_PARTICIPANT);
  });
});

describe('drawMatic roundsCount', () => {
  it('refuses a negative, fractional or non-numeric roundsCount and generates zero rounds for 0', () => {
    adHocDraw({ count: 4 });
    for (const roundsCount of [-1, 1.5, '']) {
      const result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, roundsCount });
      expect(result.error).toEqual(INVALID_VALUES);
    }
    const result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, roundsCount: 0 });
    expect(result.error).toBeUndefined();
    expect(result.matchUps).toEqual([]);
  });
});

describe('caller pairings and participantIds', () => {
  it('returns the pairs it paired by, unpadded', () => {
    adHocDraw({ count: 4 });
    const result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, roundsCount: 2 });
    expect(result.error).toBeUndefined();
    for (const roundResult of result.roundResults) {
      const pairings = [...roundResult.participantIdPairings, ...roundResult.deltaCandidate.participantIdPairings].map(
        (pairing: any) => pairing.participantIds,
      );
      for (const participantIds of pairings) expect(participantIds.length).toEqual(2);
    }
  });

  it('refuses a repeated participantId for drawMatic and writes nothing', () => {
    const { participantIds } = adHocDraw({ count: 4 });
    const [a, b, c] = participantIds;
    const requested = [a, b, a, c];
    const result: any = tournamentEngine.drawMatic({ drawId: DRAW_ID, participantIds: requested });
    expect(result.error).toEqual(DUPLICATE_VALUE);
    expect(requested).toEqual([a, b, a, c]);
    expect(storedDraw().structure.matchUps ?? []).toEqual([]);
  });

  it('refuses a repeated participantId for ad hoc rounds without a pairing shape', () => {
    const { participantIds } = adHocDraw({ count: 4 });
    const [a, b, c] = participantIds;
    const result: any = tournamentEngine.generateAdHocRounds({ drawId: DRAW_ID, participantIds: [a, b, a, c] });
    expect(result.error).toEqual(DUPLICATE_VALUE);
  });
});
