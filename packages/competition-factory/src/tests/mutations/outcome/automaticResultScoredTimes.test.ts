import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';
import { setClock } from '@Tools/clock';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { TEAM } from '@Constants/matchUpTypes';

const day = '2026-09-12';
const at = (clock: string) => `${day}T${clock}:00.000Z`;

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

const matchUp = (matchUpId: string) =>
  tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps.find((m) => m.matchUpId === matchUpId)!;

/** R1-2 completed at 10:00, then R1-1 a double walkover at 11:00, which awards R2-1 a walkover. */
function awardedWalkover(replay = false) {
  const route = vi.spyOn(decision, 'decideOutcomeV2');
  if (replay) route.mockReturnValue({});
  mocksEngine.generateTournamentRecord({
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    drawProfiles: [{ drawSize: 8 }],
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 4000,
  });
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const find = (roundNumber: number, roundPosition: number) =>
    matchUps.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition)!;
  const [origin, opponent, award, final] = [find(1, 1), find(1, 2), find(2, 1), find(3, 1)];
  const { drawId } = origin;
  setClock(at('10:00'));
  const won = { winningSide: 1 };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: opponent.matchUpId, outcome: won }).success).toBe(true);
  setClock(at('11:00'));
  const doubleWalkover = { matchUpStatus: DOUBLE_WALKOVER };
  expect(
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId: origin.matchUpId, outcome: doubleWalkover }).success,
  ).toBe(true);
  expect(matchUp(award.matchUpId)).toMatchObject({ matchUpStatus: WALKOVER, schedule: { scoredTime: at('11:00') } });
  setClock(at('12:00'));
  route.mockClear();
  return { drawId, origin, opponent, award, final, route };
}

it('dates a TEAM dual its lines decide from its last line, and measures no teammate rest from it', () => {
  const drawId = 'd';
  mocksEngine.generateTournamentRecord({
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const duals = tournamentEngine
    .allTournamentMatchUps({ inContext: true })
    .matchUps.filter((m) => m.matchUpType === TEAM);
  const dual = duals.find((m) => m.roundNumber === 1)!;
  const final = duals.find((m) => m.roundNumber === 2)!;
  // a squad member who plays no line
  const reserve = 'reserve';
  const participant = {
    participantId: reserve,
    participantType: INDIVIDUAL,
    participantRole: COMPETITOR,
    person: { standardFamilyName: 'Reserve', standardGivenName: 'Squad' },
  };
  expect(tournamentEngine.addParticipant({ participant }).success).toBe(true);
  const groupingParticipantId = dual.sides![0].participantId!;
  expect(
    tournamentEngine.addIndividualParticipantIds({ groupingParticipantId, individualParticipantIds: [reserve] })
      .success,
  ).toBe(true);
  const clocks = ['09:00', '10:00', '11:00'];
  dual.tieMatchUps!.forEach((line, index) => {
    setClock(at(clocks[index]));
    const outcome = { winningSide: 1 };
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome }).success).toBe(true);
    // undecided, the dual keeps its first score's time; decided, it takes the time of its latest line
    expect(matchUp(dual.matchUpId).schedule?.scoredTime).toBe(at(clocks[index]));
  });
  expect(matchUp(dual.matchUpId)).toMatchObject({ winningSide: 1, schedule: { scoredTime: at('11:00') } });
  setClock();
  const schedule = { scheduledDate: day, scheduledTime: '15:00' };
  expect(tournamentEngine.addMatchUpScheduleItems({ drawId, matchUpId: final.matchUpId, schedule }).success).toBe(true);
  const result = tournamentEngine.getParticipantRest({ matchUpId: final.matchUpId, asOf: at('13:00') });
  // a squad member who played no line played nothing: the dual is no one's match
  const row = result.rest!.rows.find((row) => row.participantId === reserve);
  expect(row).toMatchObject({ status: 'none', load: { total: 0, ordinal: 1 } });
  expect(row).not.toHaveProperty('fromMatchUpId');
});

it('stamps a walkover award that asks no rest of the participant it advances', () => {
  const { drawId, opponent, award, final } = awardedWalkover();
  setClock();
  const schedule = { scheduledDate: day, scheduledTime: '15:00' };
  expect(tournamentEngine.addMatchUpScheduleItems({ drawId, matchUpId: final.matchUpId, schedule }).success).toBe(true);
  const result = tournamentEngine.getParticipantRest({ matchUpId: final.matchUpId, asOf: at('13:00') });
  const winnerId = matchUp(award.matchUpId).sides!.find((side) => side.sideNumber === 2)!.participantId;
  expect(result.rest!.rows.find((row) => row.participantId === winnerId)).toMatchObject({
    fromMatchUpId: opponent.matchUpId,
    source: 'scoredTime',
    restMinutes: 180,
  });
});

it.each([false, true])('keeps the first time of an award its origin corrects (replay %s)', (replay) => {
  const { drawId, origin, award, route } = awardedWalkover(replay);
  const outcome = { matchUpStatus: DOUBLE_DEFAULT };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: origin.matchUpId, outcome }).success).toBe(true);
  expect(route).toHaveBeenCalledTimes(1);
  if (!replay)
    expect(route.mock.results.map(({ value }) => [!!value.owned, !!value.recorded])).toEqual([[true, false]]);
  expect(matchUp(award.matchUpId)).toMatchObject({
    matchUpStatus: DEFAULTED,
    winningSide: 2,
    schedule: { scoredTime: at('11:00') },
  });
});

it('clears the time of an award withdrawn on the planned path', () => {
  const { drawId, origin, award, route } = awardedWalkover();
  const removal = { matchUpId: origin.matchUpId, outcome: {}, removeScore: true };
  expect(tournamentEngine.setMatchUpStatus({ drawId, ...removal }).success).toBe(true);
  expect(route.mock.results.map(({ value }) => [!!value.owned, !!value.recorded])).toEqual([[true, false]]);
  const withdrawn = matchUp(award.matchUpId);
  expect(withdrawn.winningSide).toBeUndefined();
  expect(withdrawn.schedule ?? {}).not.toHaveProperty('scoredTime');
});
