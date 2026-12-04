import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC, MAIN, QUALIFYING, SINGLE_ELIMINATION, SWISS } from '@Constants/drawDefinitionConstants';
import { ALTERNATE, DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * AN AD HOC STRUCTURE'S LIST IS ITS ROSTER (`isAdHocRoster`, `writeAdHocRoster`). A score or a clear tallies the
 * entries there are and never rebuilds the list; found by randomized testing, where a score then a clear did not
 * restore the record because the score had rebuilt the list from the structure's matchUps.
 */

const clearOutcome = {
  score: { scoreStringSide1: '', scoreStringSide2: '' },
  matchUpStatus: TO_BE_PLAYED,
  winningSide: undefined,
};
const won = (scoreString = '6-1 6-2', winningSide = 1) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide }).outcome;

/**
 * write stamps: what a write records about itself rather than about the draw. A clear also leaves an empty `score` on
 * a matchUp generation wrote none on, as it does in every draw type: that is read as no score
 */
const STAMPS = new Set(['updatedAt', 'factory']);
const isEmptyScore = (score: any) => !!score && typeof score === 'object' && !Object.values(score).some(Boolean);
const unstamped = (value: any): any => {
  if (Array.isArray(value)) return value.map(unstamped);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, child]) => !STAMPS.has(key) && !(key === 'score' && isEmptyScore(child)))
      .map(([key, child]) => [key, unstamped(child)]),
  );
};
const withoutTally = (roster: any[]) => roster.map(({ tally, ...entry }) => entry);

const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;
const mainOf = (drawId: string) => drawOf(drawId).structures.find((structure: any) => structure.stage === MAIN);
const rosterOf = (drawId: string) => mainOf(drawId).positionAssignments;
const entrantIdsOf = (drawId: string) =>
  drawOf(drawId)
    .entries.filter((entry: any) => (entry.entryStage ?? MAIN) === MAIN && entry.entryStatus === DIRECT_ACCEPTANCE)
    .map((entry: any) => entry.participantId);

function expectCheckersClean(drawId: string) {
  const drawDefinition = drawOf(drawId);
  const integrity: any = getDrawInconsistencies({ drawDefinition, drawId });
  expect(integrity.valid).not.toEqual(false);
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  expect(getInvariantViolations({ matchUps, drawDefinition })).toEqual([]);
}

function adHocDraw() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: AD_HOC, drawSize: 7, automated: true, roundsCount: 2 }],
    setState: true,
  });
  return drawId;
}

function swissDraw() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: SWISS, drawSize: 7, idPrefix: 'swiss' }],
    setState: true,
  });
  for (let round = 1; round <= 2; round++) {
    const round = tournamentEngine.generateSwissRound({ drawId });
    expect(round.success).toEqual(true);
    const added = tournamentEngine.addAdHocMatchUps({ drawId, matchUps: round.matchUps });
    expect(added.success).toEqual(true);
  }
  return drawId;
}

function leagueDraw() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ leagueProfiles: [{ teamsCount: 5 }], setState: true });
  // the league's first round is generated unpaired: two duals are paired here, the fifth team sitting out
  const teamIds = entrantIdsOf(drawId);
  const duals = tournamentEngine
    .allDrawMatchUps({ drawId, matchUpFilters: { roundNumbers: [1], matchUpTypes: [TEAM] } })
    .matchUps.slice(0, 2);
  duals.forEach((dual: any, index: number) => {
    for (const sideNumber of [1, 2]) {
      const assigned = tournamentEngine.assignMatchUpSideParticipant({
        participantId: teamIds[index * 2 + sideNumber - 1],
        matchUpId: dual.matchUpId,
        sideNumber,
        drawId,
      });
      expect(assigned.success).toEqual(true);
    }
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  // a dual's first result writes its sides' line-ups from the draw's: done once here, so a round trip starts after it
  for (const dual of duals) {
    const stored = tournamentEngine.allDrawMatchUps({
      drawId,
      inContext: true,
      matchUpFilters: { matchUpIds: [dual.matchUpId] },
    }).matchUps[0];
    for (const result of [...decide(drawId, stored), ...clear(drawId, stored)]) expect(result.error).toBeUndefined();
  }
  return drawId;
}

/** a decided result for a matchUp: a TEAM dual's is its lines' results, a line's under its own format */
function decide(drawId: string, matchUp: any, winningSide = 1) {
  if (matchUp.matchUpType !== TEAM)
    return [
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome: won('6-1 6-2', winningSide) }),
    ];
  return matchUp.tieMatchUps.map((line: any) =>
    tournamentEngine.setMatchUpStatus({
      outcome: mocksEngine.generateOutcome({ matchUpFormat: line.matchUpFormat, matchUpStatusProfile: {}, winningSide })
        .outcome,
      matchUpId: line.matchUpId,
      drawId,
    }),
  );
}
function clear(drawId: string, matchUp: any) {
  const targets = matchUp.matchUpType === TEAM ? [...matchUp.tieMatchUps].reverse() : [matchUp];
  return targets.map((target: any) =>
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId: target.matchUpId, outcome: clearOutcome }),
  );
}

function newParticipant() {
  const participant = {
    person: { standardFamilyName: 'Outside', standardGivenName: 'Entrant' },
    participantRole: 'COMPETITOR',
    participantType: 'INDIVIDUAL',
  };
  const result = tournamentEngine.addParticipant({ participant, returnParticipant: true });
  expect(result.success).toEqual(true);
  return result.participant;
}

const firstRoundMatchUp = (drawId: string) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true, matchUpFilters: { roundNumbers: [1] } })
    .matchUps.find((matchUp: any) => !matchUp.collectionId && matchUp.sides?.every((side: any) => side.participantId));

describe.each([
  ['AD_HOC', adHocDraw],
  ['SWISS', swissDraw],
  ['league', leagueDraw],
])('%s: a score and a clear touch only the tally', (_name, generate) => {
  it('score, change and clear: the list is unchanged apart from the tally, and the clear restores the record', () => {
    const drawId = generate();
    const matchUp = firstRoundMatchUp(drawId);
    expect(matchUp).toBeDefined();
    const before = unstamped(drawOf(drawId));
    const roster = rosterOf(drawId);

    for (const result of decide(drawId, matchUp, 1)) expect(result.success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual(withoutTally(roster));
    expectCheckersClean(drawId);

    // a changed winner: the list again holds the same entries in the same order
    for (const result of decide(drawId, matchUp, 2)) expect(result.success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual(withoutTally(roster));
    expectCheckersClean(drawId);

    for (const result of clear(drawId, matchUp)) expect(result.success).toEqual(true);
    expect(rosterOf(drawId)).toEqual(roster);
    expect(unstamped(drawOf(drawId))).toEqual(before);
    expect(roster.every((entry: any) => entry.tally)).toEqual(true);
    expectCheckersClean(drawId);
  });

  it('a walkover and its clear restore the record', () => {
    const drawId = generate();
    const matchUp = firstRoundMatchUp(drawId);
    const walkover = () =>
      tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
        matchUpId: matchUp.matchUpId,
        drawId,
      });
    const before = unstamped(drawOf(drawId));
    const roster = rosterOf(drawId);

    expect(walkover().success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual(withoutTally(roster));
    expectCheckersClean(drawId);

    const cleared = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome: clearOutcome });
    expect(cleared.success).toEqual(true);
    expect(rosterOf(drawId)).toEqual(roster);
    expect(unstamped(drawOf(drawId))).toEqual(before);
  });

  it('lists every entrant once, without drawPosition, each tallied', () => {
    const drawId = generate();
    const roster = rosterOf(drawId);
    const listed = roster.map(({ participantId }: any) => participantId);
    expect(listed).toEqual(entrantIdsOf(drawId));
    expect(new Set(listed).size).toEqual(listed.length);
    expect(roster.every((entry: any) => entry.drawPosition === undefined && entry.tally)).toEqual(true);
    expectCheckersClean(drawId);
  });
});

describe('every entrant is tallied', () => {
  it('an entrant who has not played is on the roster with a 0–0 tally, and keeps it while others play', () => {
    // seven entrants and one round: three matchUps and one entrant sitting out
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: AD_HOC, drawSize: 7, automated: true, roundsCount: 1 }],
      setState: true,
    });
    const playing = new Set(
      tournamentEngine
        .allDrawMatchUps({ drawId })
        .matchUps.flatMap((matchUp: any) => matchUp.sides.map((side: any) => side.participantId)),
    );
    const sittingOut = entrantIdsOf(drawId).filter((participantId: string) => !playing.has(participantId));
    expect(sittingOut.length).toEqual(1);

    const zero = (participantId: string) => {
      const entry = rosterOf(drawId).find((assignment: any) => assignment.participantId === participantId);
      expect(entry.tally).toMatchObject({ matchUpsWon: 0, matchUpsLost: 0, setsWon: 0, gamesWon: 0, result: '0/0' });
    };
    zero(sittingOut[0]);

    for (const matchUp of tournamentEngine.allDrawMatchUps({ drawId }).matchUps) {
      expect(decide(drawId, matchUp)[0].success).toEqual(true);
    }
    zero(sittingOut[0]);
    expect(rosterOf(drawId).filter((entry: any) => entry.tally.matchUpsWon === 1).length).toEqual(3);

    // getDrawData reads the tally the roster holds, and a refresh agrees with it
    const { structures } = tournamentEngine.getEventData({ drawId, refreshResults: true }).eventData.drawsData[0];
    const results = structures[0].participantResults;
    expect(results.length).toEqual(7);
    expect(results.find((result: any) => result.participantId === sittingOut[0]).participantResult.result).toEqual(
      '0/0',
    );
  });
});

describe('roster writers', () => {
  it('a side assignment of a participant not on the roster adds them; removal from the side keeps them', () => {
    const drawId = adHocDraw();
    const { event } = tournamentEngine.getEvent({ drawId });
    const outsider = newParticipant();
    expect(
      tournamentEngine.addEventEntries({
        participantIds: [outsider.participantId],
        entryStatus: ALTERNATE,
        eventId: event.eventId,
        drawId,
      }).success,
    ).toEqual(true);
    // an ALTERNATE entry is not an entrant: it is not on the roster
    expect(rosterOf(drawId).some((entry: any) => entry.participantId === outsider.participantId)).toEqual(false);

    const round = tournamentEngine.generateAdHocMatchUps({ drawId, matchUpsCount: 1, newRound: true });
    expect(tournamentEngine.addAdHocMatchUps({ drawId, matchUps: round.matchUps }).success).toEqual(true);
    const [matchUp] = round.matchUps;
    const before = withoutTally(rosterOf(drawId));

    const assigned = tournamentEngine.assignMatchUpSideParticipant({
      participantId: outsider.participantId,
      matchUpId: matchUp.matchUpId,
      sideNumber: 1,
      drawId,
    });
    expect(assigned.success).toEqual(true);
    const after = rosterOf(drawId);
    expect(withoutTally(after)).toEqual([...before, { participantId: outsider.participantId }]);
    expect(after.at(-1).tally.result).toEqual('0/0');

    const removed = tournamentEngine.removeMatchUpSideParticipant({
      drawId,
      matchUpId: matchUp.matchUpId,
      sideNumber: 1,
    });
    expect(removed.success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual(withoutTally(after));
    expectCheckersClean(drawId);
  });

  it('draw entries join and leave the roster; a participant in a matchUp cannot leave', () => {
    const drawId = adHocDraw();
    const { event } = tournamentEngine.getEvent({ drawId });
    const outsider = newParticipant();
    const added = tournamentEngine.addEventEntries({
      participantIds: [outsider.participantId],
      eventId: event.eventId,
      drawId,
    });
    expect(added.success).toEqual(true);
    expect(rosterOf(drawId).at(-1)).toMatchObject({ participantId: outsider.participantId, tally: { result: '0/0' } });

    const removed = tournamentEngine.removeDrawEntries({
      participantIds: [outsider.participantId],
      eventId: event.eventId,
      drawId,
    });
    expect(removed.success).toEqual(true);
    expect(rosterOf(drawId).some((entry: any) => entry.participantId === outsider.participantId)).toEqual(false);

    const playing = firstRoundMatchUp(drawId).sides[0].participantId;
    const refused = tournamentEngine.removeDrawEntries({ participantIds: [playing], eventId: event.eventId, drawId });
    expect(refused.error).toBeDefined();
    expect(rosterOf(drawId).some((entry: any) => entry.participantId === playing)).toEqual(true);
  });
});

describe('SWISS generation and qualifier reservation', () => {
  function swissWithQualifying() {
    const result = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 20 } });
    tournamentEngine.setState(result.tournamentRecord);
    const { event } = tournamentEngine.addEvent({ event: { eventName: 'Swiss', eventType: SINGLES_EVENT } });
    const eventId = event.eventId;
    const { participants } = tournamentEngine.getParticipants();
    const mainIds = participants.slice(0, 6).map((participant: any) => participant.participantId);
    const qualifyingIds = participants.slice(6, 10).map((participant: any) => participant.participantId);
    tournamentEngine.addEventEntries({ participantIds: mainIds, entryStage: MAIN, eventId });
    tournamentEngine.addEventEntries({ participantIds: qualifyingIds, entryStage: QUALIFYING, eventId });
    const entries = (stage: string) =>
      tournamentEngine.getEvent({ eventId }).event.entries.filter((entry: any) => entry.entryStage === stage);

    const generated = tournamentEngine.generateDrawDefinition({
      drawEntries: entries(MAIN),
      qualifyingPlaceholder: true,
      ignoreStageSpace: true,
      qualifiersCount: 2,
      automated: false,
      drawType: SWISS,
      drawSize: 8,
      eventId,
    });
    expect(generated.success).toEqual(true);
    const drawId = generated.drawDefinition.drawId;
    tournamentEngine.addDrawDefinition({ eventId, drawDefinition: generated.drawDefinition });
    return { drawId, eventId, mainIds, entries };
  }

  it('generates one entry per entrant and one reserved seat per qualifier, none numbered', () => {
    const { drawId, mainIds } = swissWithQualifying();
    const roster = rosterOf(drawId);
    expect(withoutTally(roster)).toEqual([
      ...mainIds.map((participantId: string) => ({ participantId })),
      { qualifier: true },
      { qualifier: true },
    ]);
    expect(roster.filter((entry: any) => entry.participantId).every((entry: any) => entry.tally.result === '0/0'));
    expectCheckersClean(drawId);
  });

  it('the qualifiers a round pairs take the reserved seats, which a score then keeps', () => {
    const { drawId, eventId, mainIds, entries } = swissWithQualifying();
    const qualifying = tournamentEngine.generateDrawDefinition({
      qualifyingProfiles: [
        { structureProfiles: [{ qualifyingPositions: 2, drawSize: 4, drawType: SINGLE_ELIMINATION }] },
      ],
      drawEntries: entries(QUALIFYING),
      ignoreStageSpace: true,
      automated: true,
      drawSize: 8,
      eventId,
      drawId,
    });
    expect(qualifying.success).toEqual(true);
    tournamentEngine.addDrawDefinition({ eventId, drawDefinition: qualifying.drawDefinition, allowReplacement: true });
    const qualifyingMatchUps = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.filter((matchUp: any) => matchUp.stage === QUALIFYING);
    for (const matchUp of qualifyingMatchUps) expect(decide(drawId, matchUp)[0].error).toBeUndefined();
    const qualifierIds = qualifyingMatchUps.map((matchUp: any) => matchUp.sides[0].participantId);

    // reserved seats survive the qualifying's results
    expect(rosterOf(drawId).filter((entry: any) => entry.qualifier && !entry.participantId).length).toEqual(2);

    const round = tournamentEngine.generateSwissRound({ drawId });
    expect(round.success).toEqual(true);
    expect(round.matchUps.length).toEqual(4);
    const structureId = mainOf(drawId).structureId;
    expect(tournamentEngine.addAdHocMatchUps({ drawId, structureId, matchUps: round.matchUps }).success).toEqual(true);

    const placed = withoutTally(rosterOf(drawId));
    expect(placed.slice(0, mainIds.length)).toEqual(mainIds.map((participantId: string) => ({ participantId })));
    expect(placed.slice(mainIds.length)).toEqual(
      qualifierIds.map((participantId: string) => ({ qualifier: true, participantId })),
    );

    const [matchUp] = round.matchUps;
    expect(decide(drawId, matchUp)[0].success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual(placed);
    expectCheckersClean(drawId);
  });
});

describe('records stored before the roster', () => {
  it('a rebuilt list is read as it is, and its first score or clear brings it into shape', () => {
    const drawId = adHocDraw();
    const matchUp = firstRoundMatchUp(drawId);
    expect(decide(drawId, matchUp)[0].success).toEqual(true);

    // 7.x rebuilt the list on every score: one bare entry per participant in a matchUp, a tally only on those decided
    const record = tournamentEngine.getTournament().tournamentRecord;
    const structure = record.events[0].drawDefinitions[0].structures[0];
    const sides = structure.matchUps.flatMap((m: any) => m.sides.map((side: any) => side.participantId));
    const decided = new Set(matchUp.sides.map((side: any) => side.participantId));
    const tallies = new Map(structure.positionAssignments.map((entry: any) => [entry.participantId, entry.tally]));
    const rebuilt = [...new Set(sides)]
      .reverse()
      .map((participantId) =>
        decided.has(participantId) ? { participantId, tally: tallies.get(participantId) } : { participantId },
      );
    structure.positionAssignments = rebuilt;
    tournamentEngine.setState(record);

    // reads hold on the old shape
    const { eventData } = tournamentEngine.getEventData({ drawId, refreshResults: true });
    expect(eventData.drawsData[0].structures[0].participantResults.length).toEqual(rebuilt.length);
    expect(tournamentEngine.matchUpActions({ drawId, matchUpId: matchUp.matchUpId }).success).toEqual(true);

    // its first clear brings it into shape: the entries it held, in order, then every entrant missing, each tallied
    expect(clear(drawId, matchUp)[0].success).toEqual(true);
    const listed = rosterOf(drawId).map(({ participantId }: any) => participantId);
    expect(new Set(listed)).toEqual(new Set(entrantIdsOf(drawId)));
    expect(listed.slice(0, rebuilt.length)).toEqual(rebuilt.map(({ participantId }) => participantId));
    expect(rosterOf(drawId).every((entry: any) => entry.tally && entry.drawPosition === undefined)).toEqual(true);

    // and, in shape, the next score only tallies it
    const shaped = withoutTally(rosterOf(drawId));
    expect(decide(drawId, firstRoundMatchUp(drawId))[0].success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual(shaped);
    expectCheckersClean(drawId);
  });

  /** an AD_HOC record from 7.x that no score had reached: generation stored an empty list */
  function emptyListDraw() {
    const drawId = adHocDraw();
    const record = tournamentEngine.getTournament().tournamentRecord;
    record.events[0].drawDefinitions[0].structures[0].positionAssignments = [];
    tournamentEngine.setState(record);
    return drawId;
  }

  it('an empty list scored once lists every entrant, each tallied', () => {
    const drawId = emptyListDraw();
    const matchUp = firstRoundMatchUp(drawId);
    expect(decide(drawId, matchUp)[0].success).toEqual(true);

    const roster = rosterOf(drawId);
    expect(new Set(roster.map(({ participantId }: any) => participantId))).toEqual(new Set(entrantIdsOf(drawId)));
    expect(roster.length).toEqual(entrantIdsOf(drawId).length);
    expect(roster.every((entry: any) => entry.tally && entry.drawPosition === undefined)).toEqual(true);
    const tallyOf = (participantId: string) => roster.find((entry: any) => entry.participantId === participantId).tally;
    const [side1, side2] = matchUp.sides.map((side: any) => side.participantId);
    expect([tallyOf(side1).matchUpsWon, tallyOf(side2).matchUpsLost]).toEqual([1, 1]);
    const { eventData } = tournamentEngine.getEventData({ drawId, refreshResults: true });
    expect(eventData.drawsData[0].structures[0].participantResults.length).toEqual(entrantIdsOf(drawId).length);
    expectCheckersClean(drawId);
  });

  it('a refused score on an empty list leaves the record exactly as it was', () => {
    const drawId = emptyListDraw();
    const { matchUpId } = firstRoundMatchUp(drawId);
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
    // a score whose sets the other side won
    const outcome = { ...won('6-1 6-2', 1), winningSide: 2 };
    const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
    expect(result.error).toBeDefined();
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
    expect(rosterOf(drawId)).toEqual([]);
  });

  it('a SWISS list of numbered seats is read as it is, and the next roster write brings it into shape', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType: SWISS, drawSize: 6 }], setState: true });
    const record = tournamentEngine.getTournament().tournamentRecord;
    const structure = record.events[0].drawDefinitions[0].structures[0];
    // 7.x generated `drawSize` numbered seats holding nobody, the first reserved for a qualifier
    structure.positionAssignments = Array.from({ length: 8 }, (_, index) => ({
      drawPosition: index + 1,
      ...(index === 0 ? { qualifier: true } : {}),
    }));
    tournamentEngine.setState(record);

    expect(tournamentEngine.getSwissStandings({ drawId }).success).toEqual(true);
    expect(tournamentEngine.getEventData({ drawId }).eventData.drawsData.length).toEqual(1);
    const round = tournamentEngine.generateSwissRound({ drawId });
    expect(round.success).toEqual(true);
    expect(round.matchUps.length).toEqual(3);

    expect(tournamentEngine.addAdHocMatchUps({ drawId, matchUps: round.matchUps }).success).toEqual(true);
    expect(withoutTally(rosterOf(drawId))).toEqual([
      { qualifier: true },
      ...entrantIdsOf(drawId).map((participantId: string) => ({ participantId })),
    ]);
    expectCheckersClean(drawId);
  });
});

describe.each([AD_HOC, SWISS])('an attached %s qualifying structure', (qualifyingType) => {
  /** an ad hoc qualifying structure attached to an elimination draw: its roster is the qualifying stage's entrants */
  function attachedQualifying() {
    const {
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 16 },
      drawProfiles: [{ drawSize: 8, participantsCount: 6 }],
      setState: true,
    });
    const entered = new Set(drawOf(drawId).entries.map(({ participantId }: any) => participantId));
    const qualifyingIds = tournamentEngine
      .getParticipants()
      .participants.map(({ participantId }: any) => participantId)
      .filter((participantId: string) => !entered.has(participantId))
      .slice(0, 4);
    const entries = tournamentEngine.addEventEntries({
      participantIds: qualifyingIds,
      entryStage: QUALIFYING,
      eventId,
      drawId,
    });
    expect(entries.success).toEqual(true);

    const qualifying = tournamentEngine.generateQualifyingStructure({
      targetStructureId: mainOf(drawId).structureId,
      qualifyingPositions: 2,
      drawSize: 4,
      drawId,
    });
    const generated = tournamentEngine.generateDrawDefinition({
      drawType: qualifyingType,
      drawSize: 4,
      eventId,
      drawEntries: [],
    });
    expect(generated.success).toEqual(true);
    const structure = {
      ...generated.drawDefinition.structures[0],
      structureId: qualifying.structure.structureId,
      stage: QUALIFYING,
    };
    expect(tournamentEngine.attachQualifyingStructure({ structure, link: qualifying.link, drawId }).success).toEqual(
      true,
    );
    return { drawId, qualifyingIds, structureId: structure.structureId };
  }
  const qualifyingOf = (drawId: string) =>
    drawOf(drawId).structures.find((structure: any) => structure.stage === QUALIFYING);

  it('lists the qualifying entrants at 0–0 when attached, tallies a score, and a clear restores the record', () => {
    const { drawId, qualifyingIds, structureId } = attachedQualifying();
    const attached = qualifyingOf(drawId).positionAssignments;
    expect(withoutTally(attached)).toEqual(qualifyingIds.map((participantId: string) => ({ participantId })));
    expect(attached.every(({ tally }: any) => tally?.matchUpsWon === 0 && tally?.matchUpsLost === 0)).toEqual(true);

    const participantIdPairings = [
      { participantIds: [qualifyingIds[0], qualifyingIds[1]] },
      { participantIds: [qualifyingIds[2], qualifyingIds[3]] },
    ];
    const round = tournamentEngine.generateAdHocMatchUps({
      drawId,
      structureId,
      participantIdPairings,
      newRound: true,
    });
    expect(tournamentEngine.addAdHocMatchUps({ drawId, structureId, matchUps: round.matchUps }).success).toEqual(true);
    const before = unstamped(qualifyingOf(drawId));

    const { matchUpId, sides } = qualifyingOf(drawId).matchUps[0];
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: won() }).success).toEqual(true);
    const scored = qualifyingOf(drawId).positionAssignments;
    expect(withoutTally(scored)).toEqual(withoutTally(before.positionAssignments));
    const tallyOf = (participantId: string) => scored.find((entry: any) => entry.participantId === participantId).tally;
    expect(tallyOf(sides[0].participantId).matchUpsWon).toEqual(1);
    expect(tallyOf(sides[1].participantId).matchUpsLost).toEqual(1);

    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: clearOutcome }).success).toEqual(true);
    expect(unstamped(qualifyingOf(drawId))).toEqual(before);
    expectCheckersClean(drawId);
  });
});
