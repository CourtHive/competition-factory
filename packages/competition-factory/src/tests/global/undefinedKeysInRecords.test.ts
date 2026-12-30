import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { undefinedKeyPaths } from '@Tests/helpers/undefinedKeyPaths';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { getTournamentRecords } from '@Global/state/globalState';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { afterEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setRandomSource } from '@Tools/prng';

// constants
import { INDIVIDUAL } from '@Constants/participantConstants';
import { DOUBLES, TEAM } from '@Constants/eventConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  ADAPTIVE,
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  QUALIFYING,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

/**
 * A stored record holds a key with a value, or does not hold the key. This walks the engine's own records after every
 * step of a broad set of generations and result changes, and names each key it finds holding `undefined`.
 *
 * KNOWN lists the names the engine still writes, each with the step of the cleanup that removes it (2: one fresh
 * result clear; 3: winningSide and score deleted; 4: TEAM; 5: assignments, tallies, telemetry). The test fails both
 * ways: on a name that is not listed (a new writer), and on a listed name that no longer appears (a fixed writer, so
 * its line comes out). The list only shrinks; when it is empty, every record the engine writes is free of them.
 */
const KNOWN: Record<string, string> = {
  // step 5: position assignments, round robin tallies, position-action telemetry
  'positionAssignment.participantId': 'step 5',
  'tally.ties': 'step 5',
  'tally.subOrder': 'step 5',
  'initialAssignment.bye': 'step 5',
  'initialAssignment.participantId': 'step 5',
  'initialAssignment.qualifier': 'step 5',
  'value.entryStatus': 'step 5',
  'value.replaceWithBye': 'step 5',
};

const seen = new Map<string, { step: string; path: string }>();

function walkState(step: string) {
  for (const record of Object.values(getTournamentRecords())) {
    for (const { name, path } of undefinedKeyPaths(record)) {
      if (!seen.has(name)) seen.set(name, { step, path });
    }
  }
}

/** Every step must do what it says: a refused step would check nothing and pass. */
function step(label: string, run: () => any) {
  const result = run();
  expect(result?.error, `${label}: ${JSON.stringify(result?.error)}`).toBeUndefined();
  walkState(label);
  return result;
}

const generate = (label: string, profile: Record<string, any>) =>
  step(label, () => mocksEngine.generateTournamentRecord({ ...profile, setState: true }));

const matchUps = (matchUpFilters: Record<string, any> = {}) =>
  tournamentEngine.allTournamentMatchUps({ matchUpFilters }).matchUps ?? [];

const outcome = (scoreString: string, winningSide?: number, matchUpStatus: MatchUpStatusUnion = COMPLETED) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide, matchUpStatus }).outcome;

const setStatus = (label: string, drawId: string, matchUpId: string, result: any) =>
  step(label, () => tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: result }));

function generations() {
  const complete = (drawProfile: Record<string, any>) => ({ drawProfiles: [drawProfile], completeAllMatchUps: true });
  generate('generate SE16', complete({ drawSize: 16 }));
  generate('generate SE16, 14 participants', complete({ drawSize: 16, participantsCount: 14 }));
  generate('generate FEED_IN_CHAMPIONSHIP16', complete({ drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP }));
  generate('generate COMPASS16', complete({ drawSize: 16, drawType: COMPASS }));
  generate('generate CURTIS32', complete({ drawSize: 32, drawType: CURTIS_CONSOLATION }));
  generate('generate DOUBLE_ELIMINATION16', complete({ drawSize: 16, drawType: DOUBLE_ELIMINATION }));
  generate(
    'generate FMLC16, 14 participants',
    complete({ drawSize: 16, participantsCount: 14, drawType: FIRST_MATCH_LOSER_CONSOLATION }),
  );
  generate('generate RRWP16', complete({ drawSize: 16, drawType: ROUND_ROBIN_WITH_PLAYOFF }));
  generate('generate TEAM8', complete({ drawSize: 8, eventType: TEAM }));
  generate('generate TEAM8, 6 teams', complete({ drawSize: 8, participantsCount: 6, eventType: TEAM }));
  generate('generate DOUBLES8', complete({ drawSize: 8, eventType: DOUBLES }));
  generate(
    'generate with linked qualifying',
    complete({ drawSize: 16, qualifyingProfiles: [{ structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }] }),
  );
  generate('generate SE8 with outcomes', {
    drawProfiles: [
      {
        drawSize: 8,
        outcomes: [
          { roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 },
          { roundNumber: 1, roundPosition: 2, matchUpStatus: WALKOVER, winningSide: 2 },
          { roundNumber: 1, roundPosition: 3, scoreString: '6-1 2-1', matchUpStatus: RETIRED, winningSide: 1 },
          { roundNumber: 1, roundPosition: 4, matchUpStatus: DEFAULTED, winningSide: 2 },
        ],
      },
    ],
  });
  generate('generate SE8 with double exits', {
    drawProfiles: [
      {
        drawSize: 8,
        outcomes: [
          { roundNumber: 1, roundPosition: 1, matchUpStatus: DOUBLE_WALKOVER },
          { roundNumber: 1, roundPosition: 3, matchUpStatus: DOUBLE_DEFAULT },
        ],
      },
    ],
  });
  generate('generate SE32, 28 participants, unplayed', { drawProfiles: [{ drawSize: 32, participantsCount: 28 }] });
}

function resultsAndExits() {
  const { drawIds } = generate('SE16 with BYEs', { drawProfiles: [{ drawSize: 16, participantsCount: 14 }] });
  const drawId = drawIds[0];
  const [a, b, c] = matchUps({ roundNumbers: [1] }).filter((m: any) => m.readyToScore);

  setStatus('score', drawId, a.matchUpId, outcome('6-1 6-1', 1));
  setStatus('clear with toBePlayed', drawId, a.matchUpId, toBePlayed);
  setStatus('score again', drawId, a.matchUpId, outcome('6-1 6-1', 1));
  setStatus('change winner', drawId, a.matchUpId, outcome('6-1 6-1', 2));
  setStatus('clear with TO_BE_PLAYED only', drawId, a.matchUpId, { matchUpStatus: TO_BE_PLAYED });
  setStatus('in-progress score', drawId, a.matchUpId, outcome('3-2', undefined, IN_PROGRESS));
  setStatus('clear in-progress', drawId, a.matchUpId, toBePlayed);

  for (const [status, winningSide] of [
    [WALKOVER, 1],
    [DEFAULTED, 2],
  ] as const) {
    setStatus(`set ${status}`, drawId, b.matchUpId, { matchUpStatus: status, winningSide });
    setStatus(`remove ${status}`, drawId, b.matchUpId, toBePlayed);
  }
  setStatus('set RETIRED', drawId, b.matchUpId, outcome('6-1 2-1', 1, RETIRED));
  setStatus('remove RETIRED', drawId, b.matchUpId, toBePlayed);
  for (const status of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
    setStatus(`set ${status}`, drawId, c.matchUpId, { matchUpStatus: status });
    setStatus(`remove ${status}`, drawId, c.matchUpId, toBePlayed);
  }
  setStatus('set WALKOVER, then a score', drawId, c.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
  setStatus('replace WALKOVER with a score', drawId, c.matchUpId, outcome('6-3 6-3', 1));
  setStatus('clear the score', drawId, c.matchUpId, toBePlayed);

  // a result that advanced, then cleared from the later round back
  const feeders = matchUps({ roundNumbers: [1] }).filter((m: any) => [5, 6].includes(m.roundPosition));
  feeders.forEach((m: any) => setStatus('score a feeder', drawId, m.matchUpId, outcome('6-2 6-2', 1)));
  const fed = matchUps({ roundNumbers: [2] }).find((m: any) => m.roundPosition === 3);
  setStatus('score the fed matchUp', drawId, fed.matchUpId, outcome('6-4 6-4', 2));
  setStatus('clear the fed matchUp', drawId, fed.matchUpId, toBePlayed);
  setStatus('change a feeder winner', drawId, feeders[0].matchUpId, outcome('6-2 6-2', 2));
  feeders.forEach((m: any) => setStatus('clear a feeder', drawId, m.matchUpId, toBePlayed));

  positions(drawId);
}

function positions(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId, positionAssignments } = drawDefinition.structures[0];
  const byePosition = positionAssignments.find((assignment: any) => assignment.bye).drawPosition;
  const playerPosition = positionAssignments.find(
    (assignment: any) => assignment.participantId && assignment.drawPosition > 8,
  ).drawPosition;
  const remove = (drawPosition: number, extra = {}) =>
    tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition, ...extra });
  const bye = (drawPosition: number) => tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition });

  step('remove a BYE', () => remove(byePosition));
  step('place the BYE again', () => bye(byePosition));
  step('remove a participant', () => remove(playerPosition));
  step('place a BYE on the emptied position', () => bye(playerPosition));
  step('remove that BYE', () => remove(playerPosition));
  step('remove a participant, replacing it with a BYE', () => remove(1, { replaceWithBye: true }));
}

function clearCompletedDraws() {
  const { drawIds } = generate('SE8 completed', { drawProfiles: [{ drawSize: 8 }], completeAllMatchUps: true });
  for (const roundNumber of [3, 2, 1]) {
    for (const m of matchUps({ roundNumbers: [roundNumber] }))
      setStatus(`clear SE8 round ${roundNumber}`, drawIds[0], m.matchUpId, toBePlayed);
  }

  for (const drawType of [
    FEED_IN_CHAMPIONSHIP,
    COMPASS,
    DOUBLE_ELIMINATION,
    CURTIS_CONSOLATION,
    FIRST_MATCH_LOSER_CONSOLATION,
  ]) {
    const drawSize = drawType === CURTIS_CONSOLATION ? 32 : 16;
    const participantsCount = drawType === FIRST_MATCH_LOSER_CONSOLATION ? 14 : undefined;
    const { drawIds: ids } = generate(`${drawType} completed`, {
      drawProfiles: [{ drawSize, participantsCount, drawType }],
      completeAllMatchUps: true,
    });
    // latest round first, until nothing scored is left
    for (let pass = 0; pass < 6; pass++) {
      const scored = matchUps().filter((m: any) => m.winningSide || m.score?.scoreStringSide1);
      if (!scored.length) break;
      scored
        .sort((x: any, y: any) => (y.roundNumber ?? 0) - (x.roundNumber ?? 0))
        .forEach((m: any) => {
          // a matchUp whose result an earlier clear already removed is refused; only successful clears are walked
          const result = tournamentEngine.setMatchUpStatus({
            drawId: ids[0],
            matchUpId: m.matchUpId,
            outcome: toBePlayed,
          });
          if (!result.error) walkState(`clear ${drawType}`);
        });
    }
    expect(matchUps().filter((m: any) => m.winningSide).length, `${drawType} cleared`).toBe(0);
  }
}

function roundRobin() {
  const { drawIds } = generate('RRWP8', { drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN_WITH_PLAYOFF }] });
  const groupMatchUps = matchUps().filter((m: any) => m.readyToScore);
  groupMatchUps.forEach((m: any) => setStatus('score a group matchUp', drawIds[0], m.matchUpId, outcome('6-3 6-3', 1)));
  groupMatchUps.forEach((m: any) => setStatus('clear a group matchUp', drawIds[0], m.matchUpId, toBePlayed));
}

function linkedTeams() {
  const drawId = 'test-transitions';
  const tieFormat = resolveTieFormat('DOMINANT_DUO');
  const profile = { drawId, eventType: TEAM, drawSize: 8, tieFormat };
  const east = (position: number) =>
    matchUps({ matchUpTypes: [TEAM] }).find(
      (m: any) => m.structureName === 'East' && m.roundNumber === 1 && m.roundPosition === position,
    );
  generate('TEAM adaptive feed', {
    drawProfiles: [{ ...profile, drawType: ADAPTIVE, participantsCount: 7 }],
    nonRandom: 400101,
  });
  step('attach adaptive line-ups', () =>
    generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId }),
  );
  step('propagate the East walkover', () =>
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: east(2).matchUpId,
      outcome: { winningSide: 1, matchUpStatus: WALKOVER },
      propagateExitStatus: true,
    }),
  );

  generate('TEAM without default line-ups', {
    drawProfiles: [{ ...profile, drawType: COMPASS, participantsCount: 8 }],
    nonRandom: 400101,
  });
  step('score East without line-ups', () =>
    enterManualWinner({ drawId, matchUpId: east(1).matchUpId, outcome: { winningSide: 1 } }),
  );
}

function teams() {
  linkedTeams();
  const { drawIds } = generate('TEAM4', { drawProfiles: [{ drawSize: 4, eventType: TEAM }] });
  const drawId = drawIds[0];
  // a tieMatchUp is scored only between assigned players
  step('attach line-ups', () => generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId }));
  const dual = matchUps({ matchUpTypes: [TEAM], roundNumbers: [1] })[0];
  const ties = dual.tieMatchUps;
  ties.forEach((t: any) => setStatus('score a tieMatchUp', drawId, t.matchUpId, outcome('6-1 6-1', 1)));
  setStatus('change a tieMatchUp winner', drawId, ties[0].matchUpId, outcome('6-1 6-1', 2));
  ties.forEach((t: any) => setStatus('clear a tieMatchUp', drawId, t.matchUpId, toBePlayed));
  ties.forEach((t: any) =>
    setStatus('tieMatchUp WALKOVER', drawId, t.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }),
  );
  ties.forEach((t: any) => setStatus('clear a tieMatchUp WALKOVER', drawId, t.matchUpId, toBePlayed));
  step('reset the scorecard', () => tournamentEngine.resetScorecard({ drawId, matchUpId: dual.matchUpId }));
  setStatus('dual DOUBLE_WALKOVER', drawId, dual.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  setStatus('clear the dual', drawId, dual.matchUpId, toBePlayed);

  const { drawIds: completed } = generate('TEAM4 completed', {
    drawProfiles: [{ drawSize: 4, eventType: TEAM }],
    completeAllMatchUps: true,
  });
  for (const roundNumber of [2, 1]) {
    for (const m of matchUps({ matchUpTypes: [TEAM], roundNumbers: [roundNumber] }))
      step(`reset a round ${roundNumber} scorecard`, () =>
        tournamentEngine.resetScorecard({ drawId: completed[0], matchUpId: m.matchUpId }),
      );
  }
}

function doublesAndQualifying() {
  const { drawIds } = generate('DOUBLES8', { drawProfiles: [{ drawSize: 8, eventType: DOUBLES }] });
  const pair = matchUps({ roundNumbers: [1] })[0];
  setStatus('score a doubles matchUp', drawIds[0], pair.matchUpId, outcome('6-1 6-1', 1));
  setStatus('clear a doubles matchUp', drawIds[0], pair.matchUpId, toBePlayed);

  const { drawIds: qualifying } = generate('main with linked qualifying', {
    drawProfiles: [
      { drawSize: 16, qualifyingProfiles: [{ structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }] },
    ],
  });
  const drawId = qualifying[0];
  const qualifyingIds = matchUps({ stages: [QUALIFYING] }).map((m: any) => m.matchUpId);
  for (const roundNumber of [1, 2]) {
    for (const m of matchUps({ matchUpIds: qualifyingIds, roundNumbers: [roundNumber] }))
      if (m.readyToScore)
        setStatus(`score qualifying round ${roundNumber}`, drawId, m.matchUpId, outcome('6-1 6-1', 1));
  }
  for (const roundNumber of [2, 1]) {
    for (const m of matchUps({ matchUpIds: qualifyingIds, roundNumbers: [roundNumber] }))
      setStatus(`clear qualifying round ${roundNumber}`, drawId, m.matchUpId, toBePlayed);
  }
}

/** Events and draws built through the engine API, as a client builds them, rather than by mocksEngine. */
function engineBuilt() {
  generate('participants and a TEAM event', {
    participantsProfile: { participantsCount: 16 },
    eventProfiles: [
      {
        eventId: 'e-team',
        eventType: TEAM,
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
        participantsProfile: { participantsCount: 8 },
      },
    ],
  });
  const participantIds = tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.slice(0, 8)
    .map((participant: any) => participant.participantId);
  step('add a singles event', () =>
    tournamentEngine.addEvent({ event: { eventId: 'e-singles', eventName: 'Singles' } }),
  );
  step('enter the singles event', () => tournamentEngine.addEventEntries({ eventId: 'e-singles', participantIds }));
  for (const eventId of ['e-singles', 'e-team']) {
    const { drawDefinition } = step(`generate a draw for ${eventId}`, () =>
      tournamentEngine.generateDrawDefinition({ eventId, drawSize: 8 }),
    );
    step(`add the draw for ${eventId}`, () => tournamentEngine.addDrawDefinition({ eventId, drawDefinition }));
  }
}

afterEach(() => setRandomSource());

describe('undefinedKeyPaths', () => {
  it('names a key holding undefined by the singular of what holds it, and ignores null and absent keys', () => {
    const record = {
      events: [{ drawDefinitions: [{ structures: [{ matchUps: [{ winningSide: undefined, score: null }] }] }] }],
      tournamentName: undefined,
    };
    expect(undefinedKeyPaths(record)).toEqual([
      {
        name: 'matchUp.winningSide',
        path: 'record.events[0].drawDefinitions[0].structures[0].matchUps[0].winningSide',
      },
      { name: 'tournament.tournamentName', path: 'record.tournamentName' },
    ]);
    expect(undefinedKeyPaths({ events: [{ eventName: 'x' }] })).toEqual([]);
  });
});

it('every key the engine writes holding undefined is a known one, and every known one still occurs', () => {
  setRandomSource(17);
  seen.clear();

  generations();
  resultsAndExits();
  clearCompletedDraws();
  roundRobin();
  teams();
  doublesAndQualifying();
  engineBuilt();

  const describeSeen = (name: string) => `${name} (first at "${seen.get(name)?.step}": ${seen.get(name)?.path})`;
  const unknown = [...seen.keys()]
    .filter((name) => !(name in KNOWN))
    .sort()
    .map(describeSeen);
  const fixed = Object.keys(KNOWN)
    .filter((name) => !seen.has(name))
    .sort();

  expect(unknown, 'a writer leaves a key holding undefined: delete the key instead').toEqual([]);
  expect(fixed, 'no longer written: take it out of KNOWN').toEqual([]);
});
