import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { LADDER } from '@Constants/drawDefinitionConstants';

/**
 * Two players of a ladder agree on a day, a time and a court, or on nothing at all. Either way a result counts the same
 * and moves the same rungs, and what they had agreed on stays with the matchUp.
 */

const drawId = 'ladder';
const venueId = 'venue';
const ISO = (day: number) => `2026-03-0${day}T10:00:00.000Z`;
const scheduledDate = '2026-03-04';
const AGREED = { scheduledTime: '18:00', scheduledDate };

function challenge(schedule?: any) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId, courtsCount: 2, startTime: '08:00', endTime: '22:00' }],
    drawProfiles: [{ drawType: LADDER, drawSize: 4, drawId }],
    startDate: '2026-03-01',
    endDate: '2026-03-31',
    nonRandom: 1,
  });
  tournamentEngine.setState(tournamentRecord);
  for (const { participantId } of defined(tournamentRecord.participants).slice(0, 4))
    expect(tournamentEngine.addLadderParticipant({ addedAt: ISO(1), participantId, drawId }).success).toEqual(true);
  const [defender, challenger] = (tournamentEngine.getLadderStanding({ drawId }) as any[]).map((r) => r.participantId);
  const issued: any = tournamentEngine.issueChallenge({
    challengerParticipantId: challenger,
    defenderParticipantId: defender,
    issuedAt: ISO(1),
    drawId,
  });
  const { matchUpId } = issued;
  expect(tournamentEngine.acceptChallenge({ respondedAt: ISO(2), matchUpId, drawId }).success).toEqual(true);
  if (schedule) {
    const result = tournamentEngine.addMatchUpScheduleItems({ matchUpId, schedule, drawId });
    expect(result.success).toEqual(true);
  }
  return { challenger, defender, matchUpId };
}

const matchUp = (): any => tournamentEngine.allDrawMatchUps({ inContext: true, drawId }).matchUps?.[0];
const agreed = () => {
  const { scheduledDate, scheduledTime, courtId, venueId } = matchUp().schedule ?? {};
  return { scheduledDate, scheduledTime, courtId, venueId };
};
const rungs = () => (tournamentEngine.getLadderStanding({ drawId }) as any[]).map(({ participantId }) => participantId);
/** the ladder without what was agreed on, and without the ids and stamps that differ with every run */
const played = (players: string[]) => {
  const { matchUpStatus, winningSide, score, sides } = matchUp();
  const player = (id: string) => players.indexOf(id);
  const order = rungs().slice(0, 2).map(player);
  return {
    matchUpStatus,
    winningSide,
    sets: score?.sets,
    sides: sides.map((s: any) => player(s.participantId)),
    order,
  };
};

const places: [string, () => any][] = [
  ['a day and a time', () => AGREED],
  ['a day only', () => ({ scheduledDate })],
  [
    'a day, a time and a court',
    () => ({ ...AGREED, courtId: tournamentEngine.getVenuesAndCourts().courts[0].courtId, venueId }),
  ],
];
const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide }).outcome;

describe.each(places)('a ladder matchUp with %s', (_label, schedule) => {
  /** the same calls on a matchUp with nothing agreed on, and on one with a schedule */
  function compare(calls: (ids: { challenger: string; defender: string; matchUpId: string }) => (() => any)[]) {
    const run = (withSchedule: boolean) => {
      const ids = challenge();
      if (withSchedule)
        expect(
          tournamentEngine.addMatchUpScheduleItems({ matchUpId: ids.matchUpId, schedule: schedule(), drawId }).success,
        ).toEqual(true);
      const before = agreed();
      return calls(ids).map((call) => {
        const { success, error } = call();
        expect(agreed()).toEqual(before);
        return [success ?? false, error?.code, played([ids.defender, ids.challenger])];
      });
    };
    const bare = run(false);
    expect(run(true)).toEqual(bare);
    return bare;
  }

  it.each([
    ['a score', scored(2)],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 2 }],
    ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
    ['a retirement', { matchUpStatus: RETIRED, winningSide: 2 }],
  ])('takes %s, its correction and its clear as one without', (_result, outcome) => {
    const answers = compare(({ matchUpId }) =>
      [outcome, scored(1), { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }].map(
        (entered) => () => tournamentEngine.setMatchUpStatus({ outcome: entered, matchUpId, drawId }),
      ),
    );
    expect(answers.map(([success]) => success)).toEqual([true, true, true]);
  });

  it('is reported, confirmed and moves the rungs as one without', () => {
    const answers = compare(({ challenger, defender, matchUpId }) => {
      const side = matchUp().sides.find((s: any) => s.participantId === challenger).sideNumber;
      const outcome = { winningSide: side, score: scored(side).score };
      return [
        () =>
          tournamentEngine.submitResult({ participantId: challenger, submittedAt: ISO(4), matchUpId, outcome, drawId }),
        () => tournamentEngine.confirmResult({ participantId: defender, confirmedAt: ISO(5), matchUpId, drawId }),
        () => tournamentEngine.applyLadderMovement({ trigger: 'RESULT', appliedAt: ISO(5), matchUpId, drawId }),
      ];
    });
    expect(answers.map(([success]) => success)).toEqual([true, true, true]);
    // the challenger won, and stands above
    expect((answers[2][2] as any).order).toEqual([1, 0]);
  });
});
