import { getParticipantRest, getParticipantsRest } from '@Query/matchUps/scheduling/getParticipantRest';
import { getParticipantRest as oracleParticipantRest } from './oracle/participantRestOracle';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and fixtures
import { DOUBLES_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { MISSING_MATCHUP_ID } from '@Constants/errorConditionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * The batch (`getParticipantsRest`) must answer every request exactly as the single-call implementation
 * that shipped before it did. The oracle is that implementation, copied verbatim; every matchUp of a
 * tournament built to exercise each rung of the rest ladder is asked about at several instants, on
 * several days and in several frames, all in ONE batch call, and each answer must deep-equal the
 * oracle's. The single call, now a batch of one, is held to the oracle the same way.
 */

const day1 = '2026-09-12';
const day2 = '2026-09-13';
const utc = (date: string, clock: string) => `${date}T${clock}:00.000Z`;
const plusMinutes = (clock: string, minutes: number) => {
  const [hours, mins] = clock.split(':').map(Number);
  const total = hours * 60 + mins + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

function schedule(matchUp: any, schedule: Record<string, any>) {
  const result = tournamentEngine.addMatchUpScheduleItems({
    removePriorValues: true,
    matchUpId: matchUp.matchUpId,
    drawId: matchUp.drawId,
    schedule,
  });
  expect(result.success, JSON.stringify(result.error)).toEqual(true);
}

function complete(matchUp: any, winningSide: 1 | 2 = 1) {
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide });
  const result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, drawId: matchUp.drawId, outcome });
  expect(result.success).toEqual(true);
}

/**
 * Round 1 carries one rest source per matchUp, rotating through the ladder: a recorded endTime, a score with
 * no endTime (scoredTime), started but unfinished, called but not started, scheduled on a court only, a
 * walkover, and unscheduled. Round 2 is scheduled later in the day with some sides decided, so undecided
 * sides (pending rows) and feeders appear. Doubles share the day with singles.
 */
function seedLadderTournament() {
  const {
    drawIds: [singlesDrawId, doublesDrawId],
  } = mocksEngine.generateTournamentRecord({
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    drawProfiles: [
      { drawSize: 16, eventType: SINGLES_EVENT, eventName: 'Singles' },
      { drawSize: 8, eventType: DOUBLES_EVENT, eventName: 'Doubles' },
    ],
    venueProfiles: [{ courtsCount: 6 }],
    startDate: day1,
    endDate: day2,
    nonRandom: 1,
    setState: true,
  });

  const matchUps = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps as any[];
  const courtIds = (tournamentEngine.getVenuesAndCourts().courts ?? []).map((court: any) => court.courtId);
  const round = (drawId: string, roundNumber: number) =>
    matchUps()
      .filter((matchUp) => matchUp.drawId === drawId && matchUp.roundNumber === roundNumber)
      .sort((a, b) => a.roundPosition - b.roundPosition);

  const singlesR1 = round(singlesDrawId, 1);
  singlesR1.forEach((matchUp, i) => {
    const scheduledTime = `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
    const courtId = courtIds[i % courtIds.length];
    switch (i % 7) {
      case 0: // measured: completed with a recorded finish
        schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId });
        complete(matchUp);
        schedule(matchUp, {
          endTime: plusMinutes(scheduledTime, 70),
          startTime: scheduledTime,
          scheduledDate: day1,
          scheduledTime,
          courtId,
        });
        break;
      case 1: // proxy: completed, scored, no endTime
        schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId });
        complete(matchUp, 2);
        break;
      case 2: // started, not finished
        schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId, startTime: scheduledTime });
        break;
      case 3: // called, not started
        schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId, calledAt: utc(day1, scheduledTime) });
        break;
      case 4: // scheduled on a court only
        schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId });
        break;
      case 5: {
        // a walkover is not load
        schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId });
        const result = tournamentEngine.setMatchUpStatus({
          outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
          matchUpId: matchUp.matchUpId,
          drawId: matchUp.drawId,
        });
        expect(result.success, JSON.stringify(result.error)).toEqual(true);
        break;
      }
      default: // unscheduled
        break;
    }
  });

  // Round 2 later the same day: some sides decided by round 1, some still to come.
  round(singlesDrawId, 2).forEach((matchUp, i) =>
    schedule(matchUp, { scheduledDate: day1, scheduledTime: `${13 + i}:00`, courtId: courtIds[i % courtIds.length] }),
  );

  // Doubles the same day: one finished early, one in progress, the rest scheduled.
  const doublesR1 = round(doublesDrawId, 1);
  doublesR1.forEach((matchUp, i) => {
    const scheduledTime = `${String(8 + i).padStart(2, '0')}:00`;
    schedule(matchUp, { scheduledDate: day1, scheduledTime, courtId: courtIds[(i + 3) % courtIds.length] });
  });
  complete(doublesR1[0]);
  schedule(doublesR1[1], {
    scheduledDate: day1,
    scheduledTime: '09:00',
    courtId: courtIds[4],
    startTime: '09:05',
  });

  // An undated score: no scheduledDate, so the day comes from scoredTime.
  const undated = round(singlesDrawId, 1).find((matchUp) => !matchUp.schedule?.scheduledDate && !matchUp.winningSide);
  if (undated) complete(undated);

  return matchUps();
}

const INSTANTS = [
  utc(day1, '07:30'),
  utc(day1, '09:20'),
  utc(day1, '10:15'),
  utc(day1, '12:00'),
  utc(day1, '18:45'),
  utc(day2, '09:00'),
  'not-an-instant',
];
const DAYS = [undefined, day1, day2];
const FRAMES: Record<string, any>[] = [{}, { timeZone: 'America/New_York' }, { utcOffsetMinutes: 120 }];

describe('getParticipantsRest — answer for answer, the single-call implementation it replaces', () => {
  it('a batch over every matchUp, instant, day and frame deep-equals the oracle per request', () => {
    const matchUps = seedLadderTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    const ids = [...matchUps.map((matchUp) => matchUp.matchUpId), 'no-such-matchUp'];

    let compared = 0;
    let evaluated = 0;
    const statuses = new Set<string>();
    for (const frame of FRAMES) {
      const requests = ids.flatMap((matchUpId) =>
        INSTANTS.flatMap((asOf) => DAYS.map((scheduledDate) => ({ matchUpId, asOf, scheduledDate }))),
      );
      const batch: any = getParticipantsRest({ tournamentRecord: tournamentRecord as any, requests, ...frame });
      expect(batch.error).toBeUndefined();
      expect(batch.rests).toHaveLength(requests.length);

      requests.forEach((request, i) => {
        const oracle: any = oracleParticipantRest({
          tournamentRecord: tournamentRecord as any,
          ...request,
          ...frame,
        });
        expect(batch.rests[i], JSON.stringify({ request, frame })).toEqual(oracle.rest);
        compared += 1;
        if (oracle.rest?.evaluated) {
          evaluated += 1;
          for (const row of oracle.rest.rows) statuses.add(row.status);
        }
      });
    }

    // The scenario must actually exercise the analysis, or the equality above proves little.
    expect(compared).toBeGreaterThan(1000);
    expect(evaluated).toBeGreaterThan(200);
    for (const status of ['onCourt', 'resting', 'rested', 'none']) expect(statuses.has(status), status).toBe(true);
  });

  it('the single call, now a batch of one, deep-equals the oracle too', () => {
    const matchUps = seedLadderTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    for (const matchUp of matchUps) {
      for (const asOf of INSTANTS) {
        const params = { tournamentRecord: tournamentRecord as any, matchUpId: matchUp.matchUpId, asOf };
        expect(getParticipantRest(params)).toEqual(oracleParticipantRest(params));
      }
    }
  });

  it('answers in request order, so one matchUp asked about on two days gets two answers', () => {
    const matchUps = seedLadderTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    const target = matchUps.find((matchUp) => matchUp.roundNumber === 2 && matchUp.schedule?.scheduledDate);
    const requests = [
      { matchUpId: target.matchUpId, asOf: utc(day1, '18:45'), scheduledDate: day1 },
      { matchUpId: target.matchUpId, asOf: utc(day2, '09:00'), scheduledDate: day2 },
    ];
    const { rests }: any = getParticipantsRest({ tournamentRecord: tournamentRecord as any, requests });
    expect(rests.map((rest: any) => rest.scheduledDate)).toEqual([day1, day2]);
  });

  it('refuses a request with no matchUpId, naming which one', () => {
    seedLadderTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    const result: any = getParticipantsRest({
      tournamentRecord: tournamentRecord as any,
      requests: [{ matchUpId: 'x', asOf: utc(day1, '12:00') }, { asOf: utc(day1, '12:00') } as any],
    });
    expect(result.error).toEqual(MISSING_MATCHUP_ID);
    expect(result.context).toEqual({ requestIndex: 1 });
  });

  it('refuses a call without requests: there is no implicit "every matchUp"', () => {
    seedLadderTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    const result: any = getParticipantsRest({ tournamentRecord: tournamentRecord as any } as any);
    expect(result.error).toBeDefined();
    expect(result.rests).toBeUndefined();
  });

  it('an empty request list answers nothing', () => {
    seedLadderTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    expect(getParticipantsRest({ tournamentRecord: tournamentRecord as any, requests: [] })).toEqual({ rests: [] });
  });
});

/**
 * A TEAM draw of eight, DOMINANT_DUO (one doubles line, two singles lines), with line-ups and a reserve on one squad
 * who plays no line. Round 1 covers each way a dual reaches the day: decided by its lines, under way with a line
 * still to play, decided by a result entered directly, and lines scheduled on their own times. Round 2 waits later
 * in the day, so its rows measure squads from round 1. A dual counts for nobody's load or rest; its lines do.
 */
function seedTeamTournament() {
  const drawId = 'team';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 8, eventType: TEAM_EVENT, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    venueProfiles: [{ courtsCount: 6 }],
    startDate: day1,
    endDate: day2,
    nonRandom: 1,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);

  const matchUps = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps as any[];
  const courtIds = (tournamentEngine.getVenuesAndCourts().courts ?? []).map((court: any) => court.courtId);
  const duals = (roundNumber: number) =>
    matchUps()
      .filter((matchUp) => matchUp.matchUpType === TEAM && matchUp.roundNumber === roundNumber)
      .sort((a, b) => a.roundPosition - b.roundPosition);
  const [decided, underWay, direct, apart] = duals(1);

  const participant = {
    person: { standardFamilyName: 'Reserve', standardGivenName: 'Squad' },
    participantRole: COMPETITOR,
    participantType: INDIVIDUAL,
    participantId: 'reserve',
  };
  expect(tournamentEngine.addParticipant({ participant }).success).toBe(true);
  const added = tournamentEngine.addIndividualParticipantIds({
    groupingParticipantId: decided.sides[0].participantId,
    individualParticipantIds: ['reserve'],
  });
  expect(added.success).toBe(true);

  const scoreLine = (matchUp: any, winningSide: 1 | 2 = 1) => {
    const outcome = { winningSide };
    const result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, drawId, outcome });
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
  };
  const scoreAt = (matchUp: any, clock: string, winningSide: 1 | 2 = 1) => {
    setClock(utc(day1, clock));
    scoreLine(matchUp, winningSide);
    setClock();
  };

  // decided by its lines, which carry the clock: the dual takes its scoredTime from the last
  schedule(decided, { scheduledDate: day1, scheduledTime: '09:00', courtId: courtIds[0] });
  const [doubles, singles1, singles2] = decided.tieMatchUps;
  scoreAt(doubles, '09:40');
  scoreAt(singles1, '10:10');
  scoreAt(singles2, '10:50', 2);

  // under way: one line scored, one on court, one still to come
  schedule(underWay, { scheduledDate: day1, scheduledTime: '09:00', courtId: courtIds[1], startTime: '09:00' });
  scoreAt(underWay.tieMatchUps[0], '09:50');
  schedule(underWay.tieMatchUps[1], {
    scheduledDate: day1,
    scheduledTime: '10:00',
    courtId: courtIds[2],
    startTime: '10:00',
  });

  // a result entered directly: nobody is known to have played it
  schedule(direct, { scheduledDate: day1, scheduledTime: '09:30', courtId: courtIds[3] });
  setClock(utc(day1, '11:00'));
  const result = tournamentEngine.setMatchUpStatus({
    outcome: { winningSide: 1 },
    matchUpId: direct.matchUpId,
    disableAutoCalc: true,
    drawId,
  });
  expect(result.success, JSON.stringify(result.error)).toEqual(true);
  setClock();

  // lines placed on their own times, away from their dual: one recorded finish, one called, one scheduled
  schedule(apart, { scheduledDate: day1, scheduledTime: '08:00' });
  const [apartDoubles, apartSingles1, apartSingles2] = apart.tieMatchUps;
  schedule(apartDoubles, { scheduledDate: day1, scheduledTime: '09:00', courtId: courtIds[4] });
  scoreLine(apartDoubles);
  schedule(apartDoubles, { scheduledDate: day1, scheduledTime: '09:00', startTime: '09:00', endTime: '10:20' });
  schedule(apartSingles1, { scheduledDate: day1, scheduledTime: '11:00', calledAt: utc(day1, '11:00') });
  schedule(apartSingles2, { scheduledDate: day1, scheduledTime: '12:00', courtId: courtIds[5] });

  duals(2).forEach((matchUp, i) =>
    schedule(matchUp, { scheduledDate: day1, scheduledTime: `${14 + i}:00`, courtId: courtIds[i % courtIds.length] }),
  );
  schedule(duals(3)[0], { scheduledDate: day2, scheduledTime: '10:00', courtId: courtIds[0] });

  return { matchUps: matchUps(), teamId: decided.sides[0].participantId };
}

/** The same matchUps with one team's members unknown, so its side stands for itself and its duals count for it. */
function withoutMembers(matchUps: any[], teamId: string) {
  return matchUps.map((matchUp) =>
    matchUp.matchUpType === TEAM
      ? {
          ...matchUp,
          sides: matchUp.sides.map((side: any) =>
            side.participantId === teamId
              ? { ...side, participant: { ...side.participant, individualParticipantIds: [] } }
              : side,
          ),
        }
      : matchUp,
  );
}

describe('getParticipantsRest — TEAM duals and their lines, answer for answer with the oracle', () => {
  afterEach(() => setClock());

  it('a batch over every dual and line, instant, day and frame deep-equals the oracle per request', () => {
    const { matchUps, teamId } = seedTeamTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    const ids = matchUps.map((matchUp) => matchUp.matchUpId);
    const dualIds = new Set(matchUps.filter((matchUp) => matchUp.matchUpType === TEAM).map((m) => m.matchUpId));

    let compared = 0;
    let evaluated = 0;
    let measuredFromLines = 0;
    let measuredFromDuals = 0;
    for (const hydrated of [undefined, withoutMembers(matchUps, teamId)]) {
      for (const frame of FRAMES) {
        const requests = ids.flatMap((matchUpId) =>
          INSTANTS.flatMap((asOf) => DAYS.map((scheduledDate) => ({ matchUpId, asOf, scheduledDate }))),
        );
        const batch: any = getParticipantsRest({
          tournamentRecord: tournamentRecord as any,
          ...(hydrated && { matchUps: hydrated }),
          requests,
          ...frame,
        });
        expect(batch.error).toBeUndefined();
        expect(batch.rests).toHaveLength(requests.length);

        requests.forEach((request, i) => {
          const oracle: any = oracleParticipantRest({
            tournamentRecord: tournamentRecord as any,
            ...(hydrated && { matchUps: hydrated }),
            ...request,
            ...frame,
          });
          expect(batch.rests[i], JSON.stringify({ request, frame, memberless: !!hydrated })).toEqual(oracle.rest);
          compared += 1;
          if (!oracle.rest?.evaluated) return;
          evaluated += 1;
          for (const row of oracle.rest.rows) {
            if (!row.fromMatchUpId || row.pendingUpstream) continue;
            if (dualIds.has(row.fromMatchUpId)) measuredFromDuals += 1;
            else measuredFromLines += 1;
          }
        });
      }
    }

    // The scenario must reach players measured from their lines, and a memberless team measured from its dual.
    expect(compared).toBeGreaterThan(1000);
    expect(evaluated).toBeGreaterThan(200);
    expect(measuredFromLines).toBeGreaterThan(0);
    expect(measuredFromDuals).toBeGreaterThan(0);
  });

  it('the single call deep-equals the oracle on every dual and line', () => {
    const { matchUps } = seedTeamTournament();
    const { tournamentRecord } = tournamentEngine.getTournament();
    for (const matchUp of matchUps) {
      for (const asOf of INSTANTS) {
        const params = { tournamentRecord: tournamentRecord as any, matchUpId: matchUp.matchUpId, asOf };
        expect(getParticipantRest(params)).toEqual(oracleParticipantRest(params));
      }
    }
  });
});
