import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// constants
import { DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  INVALID_VALUES,
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';

const drawId = 'draw';
const eventId = 'event';
const notes = 'Played before the final was corrected: 6-3 6-3';

const collection = { matchUpType: 'SINGLES', collectionId: 'singles', matchUpCount: 3, matchUpValue: 1 };
const TEAM_DRAW = {
  tieFormat: { collectionDefinitions: [collection], winCriteria: { valueGoal: 2 } },
  eventType: TEAM,
};

const matchUpsOf = (params: any) => tournamentEngine.allDrawMatchUps(params).matchUps;
const record = () => tournamentEngine.getTournament().tournamentRecord;
const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId }).matchUps ?? [];
const first = (roundPosition: number) =>
  matchUps().find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === roundPosition);
const stored = (matchUpId: string) => matchUps().find((matchUp) => matchUp.matchUpId === matchUpId);

/** the record without the notes, and without the stamps of when it changed and by which version */
const withoutNotes = () => {
  const stamps = new Set(['notes', 'updatedAt', 'factory']);
  return JSON.stringify(record(), (key, value) => (stamps.has(key) ? undefined : value));
};

function generate(drawProfile = {}) {
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 7, drawSize: 8, eventId, drawId, ...drawProfile },
    ],
    setState: true,
    nonRandom: 1,
  });
  expect(result.error).toBeUndefined();
}

let notices: any[];
beforeEach(() => {
  notices = [];
  setSubscriptions({ subscriptions: { modifyMatchUp: (payloads: any[]) => notices.push(...payloads) } });
});
afterEach(() => setSubscriptions({ subscriptions: {} }));

describe('setMatchUpNotes', () => {
  it.each([
    ['unplayed', undefined],
    ['played', { winningSide: 1, score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 }] } }],
    ['retired', { matchUpStatus: RETIRED, winningSide: 2 }],
    ['a walkover with a reason', { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ])('writes, replaces and removes the notes of a matchUp that is %s, and nothing else', (_label, outcome) => {
    generate();
    const { matchUpId } = [1, 2, 3, 4].map(first).find((matchUp) => matchUp.matchUpStatus !== 'BYE');
    if (outcome) {
      const params = { disableScoreValidation: true, propagateExitStatus: true, matchUpId, outcome, drawId };
      expect(tournamentEngine.setMatchUpStatus(params).success).toEqual(true);
    }
    const before = withoutNotes();

    for (const text of [notes, 'another text']) {
      notices.length = 0;
      expect(tournamentEngine.setMatchUpNotes({ notes: text, matchUpId, drawId }).success).toEqual(true);
      expect(stored(matchUpId).notes).toEqual(text);
      expect(notices.map(({ matchUp }) => [matchUp.matchUpId, matchUp.notes])).toEqual([[matchUpId, text]]);
      expect(withoutNotes()).toEqual(before);
    }

    // the same text again is no change
    notices.length = 0;
    expect(tournamentEngine.setMatchUpNotes({ notes: 'another text', matchUpId, drawId }).success).toEqual(true);
    expect(notices).toEqual([]);

    for (const nothing of ['', '  ', null]) {
      tournamentEngine.setMatchUpNotes({ matchUpId, drawId, notes });
      expect(tournamentEngine.setMatchUpNotes({ notes: nothing, matchUpId, drawId }).success).toEqual(true);
      expect('notes' in stored(matchUpId)).toEqual(false);
      expect(withoutNotes()).toEqual(before);
    }
  });

  it('writes notes on a BYE, and on a team matchUp and its lines', () => {
    generate();
    const bye = matchUps().find((matchUp) => matchUp.matchUpStatus === 'BYE');
    expect(tournamentEngine.setMatchUpNotes({ matchUpId: bye.matchUpId, drawId, notes }).success).toEqual(true);
    expect(stored(bye.matchUpId).notes).toEqual(notes);

    generate(TEAM_DRAW);
    const dual = first(1).tieMatchUps ? first(1) : first(2);
    const line = dual.tieMatchUps[0];
    expect(tournamentEngine.setMatchUpNotes({ matchUpId: dual.matchUpId, drawId, notes }).success).toEqual(true);
    expect(stored(dual.matchUpId).notes).toEqual(notes);
    expect(stored(line.matchUpId).notes).toBeUndefined();
    expect(tournamentEngine.setMatchUpNotes({ matchUpId: line.matchUpId, notes: 'line', drawId }).success).toEqual(
      true,
    );
    expect(stored(line.matchUpId).notes).toEqual('line');
  });

  it('refuses a call that cannot be read, and leaves the notes as they are', () => {
    generate();
    const { matchUpId } = first(2);
    tournamentEngine.setMatchUpNotes({ matchUpId, drawId, notes });
    const call = (params: any) => tournamentEngine.setMatchUpNotes(params).error;
    expect(call({ matchUpId, drawId })).toEqual(MISSING_VALUE);
    expect(call({ notes: { text: 'x' }, matchUpId, drawId })).toEqual(INVALID_VALUES);
    expect(call({ matchUpId: 'unknown', drawId, notes })).toEqual(MATCHUP_NOT_FOUND);
    expect(call({ matchUpId, notes })).toEqual(MISSING_DRAW_DEFINITION);
    expect(stored(matchUpId).notes).toEqual(notes);
  });
});

describe('published matchUps', () => {
  it.each([
    ['singles', {}],
    ['teams', TEAM_DRAW],
  ])('leave the notes of %s out, and keep them for the desk', (_label, drawProfile) => {
    generate(drawProfile);
    const { matchUpId, tieMatchUps } = [1, 2, 3, 4].map(first).find((matchUp) => matchUp.matchUpStatus !== 'BYE');
    const secret = 'for the desk only';
    for (const id of [matchUpId, tieMatchUps?.[0]?.matchUpId].filter(Boolean))
      expect(tournamentEngine.setMatchUpNotes({ matchUpId: id, notes: secret, drawId }).success).toEqual(true);
    const { startDate } = record();
    tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: startDate, scheduledTime: '10:00' },
      matchUpId,
      drawId,
    });
    expect(tournamentEngine.publishEvent({ eventId }).success).toEqual(true);
    expect(tournamentEngine.publishOrderOfPlay().success).toEqual(true);

    const participants = { withMatchUps: true, withDraws: true, withEvents: true };
    for (const read of [
      (usePublishState: boolean) => tournamentEngine.getEventData({ usePublishState, eventId }),
      (usePublishState: boolean) => tournamentEngine.competitionScheduleMatchUps({ usePublishState }),
      (usePublishState: boolean) => tournamentEngine.allTournamentMatchUps({ inContext: true, usePublishState }),
      (usePublishState: boolean) => tournamentEngine.getParticipants({ ...participants, usePublishState }),
      (usePublishState: boolean) => matchUpsOf({ inContext: true, usePublishState, drawId }),
    ]) {
      const published = JSON.stringify(read(true));
      expect(published).toContain(matchUpId);
      expect(published).not.toContain(secret);
      expect(JSON.stringify(read(false))).toContain(secret);
    }
  });
});
