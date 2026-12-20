import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { outcomeSnapshot } from '@Query/outcomeAccount/outcomeSnapshot';
import { describeOutcome } from '@Query/outcomeAccount/describeOutcome';
import { outcomeAccount } from '@Query/outcomeAccount/outcomeAccount';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecord } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP, MAIN, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpState, OutcomeSnapshot } from '@Query/outcomeAccount/outcomeAccountTypes';
import { COMPLETED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

const DRAW_ID = 'draw';

function win(winningSide: 1 | 2): MatchUpOutcome {
  const [won, lost] = ['6-1 6-2', '1-6 2-6'];
  const games = (first: number, second: number, setNumber: number) => ({
    side1Score: winningSide === 1 ? first : second,
    side2Score: winningSide === 1 ? second : first,
    winningSide,
    setNumber,
  });
  return {
    score: {
      scoreStringSide1: winningSide === 1 ? won : lost,
      scoreStringSide2: winningSide === 1 ? lost : won,
      sets: [games(6, 1, 1), games(6, 2, 2)],
    },
    matchUpStatus: COMPLETED,
    winningSide,
  };
}

function setUp(drawProfile: Record<string, unknown>, team = false) {
  const teamProfile = team ? { eventType: TEAM_EVENT, tieFormat: resolveTieFormat('DOMINANT_DUO') } : {};
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: DRAW_ID, ...drawProfile, ...teamProfile }],
    nonRandom: 400101,
    setState: true,
  });
  if (team) generateAndAttachLineUps(engine, { drawId: DRAW_ID, useDefaultEventRanking: true });

  const records = () => {
    const tournamentRecord = getTournamentRecord(engine.getTournamentId());
    const event = tournamentRecord?.events?.[0];
    const drawDefinition = event?.drawDefinitions?.[0];
    if (!drawDefinition) throw new Error('no draw');
    return { tournamentRecord, event, drawDefinition };
  };
  /** enter an outcome and say what it did, participants unnamed */
  const tell = (matchUpId: string, outcome: MatchUpOutcome) => {
    const before = outcomeSnapshot(records());
    const result = engine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome });
    const account = outcomeAccount({ before, after: outcomeSnapshot(records()), request: { matchUpId } });
    const { statements = [] } = describeOutcome({ outcomeAccount: account });
    return { result, account, said: statements.map(({ text }) => text) };
  };
  const matchUps = (): HydratedMatchUp[] => engine.allTournamentMatchUps({ inContext: true }).matchUps ?? [];
  return { tell, matchUps, records };
}

describe('what a call did, said plainly', () => {
  it('follows a result through a feed-in draw: winner on, loser across, and on again through a BYE', () => {
    const { tell, matchUps } = setUp({ drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 7 });
    const main = (roundNumber: number) =>
      matchUps().filter((matchUp) => matchUp.stage === MAIN && matchUp.roundNumber === roundNumber);
    const played = main(1).filter((matchUp) => matchUp.readyToScore);

    const first = tell(played[0].matchUpId, win(1));
    expect(first.said).toEqual([
      'Main, Quarterfinal, match 2: Participant A defeated Participant B, 6-1 6-2.',
      'Participant A advances to Main, Semifinal, match 1, side 2.',
      'Participant B moves to Consolation, C-Semifinal-Q, match 1, side 2 as the loser of Main, Quarterfinal, match 2.',
      'Participant B goes on through the BYE to Consolation, C-Semifinal, match 1, side 2.',
    ]);
    // every event names the one before it that it follows from
    expect(first.account.events.map(({ cause }) => (cause.kind === 'event' ? cause.eventId : cause.kind))).toEqual([
      'request',
      1,
      1,
      3,
    ]);

    // the score is read from the winner's side
    expect(tell(played[1].matchUpId, win(2)).said[0]).toEqual(
      'Main, Quarterfinal, match 3: Participant A defeated Participant B, 6-1 6-2.',
    );
    expect(tell(played[2].matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }).said[0]).toEqual(
      'Main, Quarterfinal, match 4: Participant A won by walkover over Participant B.',
    );

    const [semi, otherSemi] = main(2);
    tell(semi.matchUpId, win(1));
    // a double walkover produces nobody: the finalist is given the final, and BYEs stand where losers were due
    expect(tell(otherSemi.matchUpId, { matchUpStatus: DOUBLE_WALKOVER }).said).toEqual([
      'Main, Semifinal, match 2: the matchUp is now a double walkover.',
      'As a result, Participant A receives a walkover in Main, Final, match 1, with no opponent to come.',
      'With no loser to come from Main, Semifinal, match 2, a BYE was placed in Consolation, C-Semifinal, match 1, side 1.',
      'Participant B goes on through the BYE to Consolation, C-Final-Q, match 1, side 1.',
      'With no loser to come from Main, Final, match 1, a BYE was placed in Consolation, C-Final, match 1, side 1.',
    ]);

    // the same result entered again changes nothing, and says so
    const again = tell(played[0].matchUpId, win(1));
    expect(again.result.success).toEqual(true);
    expect(again.said).toEqual(['Nothing changed.']);
  });

  it('tells a line from the dual it decides', () => {
    const { tell, matchUps } = setUp({ drawType: SINGLE_ELIMINATION, drawSize: 4 }, true);
    const dual = matchUps().find((matchUp) => matchUp.tieMatchUps && matchUp.roundNumber === 1);
    const lines = (dual?.tieMatchUps ?? []).filter((line) => line.matchUpType === SINGLES_MATCHUP);

    expect(tell(lines[0].matchUpId, win(1)).said).toEqual([
      'Main, Semifinal, match 1, Singles 1: Participant A defeated Participant B, 6-1 6-2.',
      'Main, Semifinal, match 1 now stands at 1-0.',
    ]);
    const deciding = tell(lines[1].matchUpId, win(1));
    expect(deciding.said).toEqual([
      'Main, Semifinal, match 1, Singles 2: Participant A defeated Participant B, 6-1 6-2.',
      'That decided Main, Semifinal, match 1: Participant C defeated Participant D, 2-0.',
      'Participant C advances to Main, Final, match 1, side 1.',
    ]);

    // a team's own line-up travelling with it is in the account, and is said only when asked for
    const lineUp = deciding.account.events.find((event) => event.type === 'lineUpPlaced');
    expect(lineUp).toMatchObject({ sideNumber: 1, place: { roundNumber: 2 }, cause: { kind: 'event', eventId: 3 } });
    const { statements = [] } = describeOutcome({ outcomeAccount: deciding.account, detail: true });
    expect(statements.at(-1)?.text).toEqual(
      "Participant C's line-up (2 players) is set on side 1 of Main, Final, match 1.",
    );
  });

  it('says when a group completes and when a late change reorders it', () => {
    const { tell, matchUps } = setUp({ drawType: ROUND_ROBIN, drawSize: 4 });
    const all = matchUps();
    const told = all.map((matchUp, index) => tell(matchUp.matchUpId, win(index % 2 ? 2 : 1)));
    expect(told.slice(0, -1).every(({ said }) => said.length === 1)).toEqual(true);
    expect(told.at(-1)?.said).toEqual([
      'Group 1, Round 3: Participant A defeated Participant B, 6-1 6-2.',
      'Group 1 is complete. Final order: 1. Participant A, 2. Participant B, 3. Participant C, 4. Participant D.',
    ]);
    expect(tell(all[0].matchUpId, win(2)).said).toEqual([
      'The result of Group 1, Round 1 was changed: Participant A defeated Participant B, 6-1 6-2 (before, Participant B had won, 6-1 6-2).',
      'The final order of Group 1 changed: 1. Participant C, 2. Participant A, 3. Participant B, 4. Participant D.',
    ]);
  });

  it('names participants only when asked to', () => {
    const { tell, matchUps, records } = setUp({ drawType: SINGLE_ELIMINATION, drawSize: 4 });
    const [matchUp] = matchUps();
    const { account } = tell(matchUp.matchUpId, win(1));
    const { tournamentRecord } = records();
    const { text } = describeOutcome({ outcomeAccount: account, tournamentRecord, withNames: true });
    const [winner, loser] = (matchUp.sides ?? []).map((side) => side.participant?.participantName);
    expect(text).toContain(`${winner} defeated ${loser}, 6-1 6-2.`);
    expect(text).not.toContain('Participant A');
  });

  it('is returned by setMatchUpStatus when asked for, and worded by the engine', () => {
    const { matchUps } = setUp({ drawType: SINGLE_ELIMINATION, drawSize: 4 });
    const [matchUp] = matchUps();
    const params = { drawId: DRAW_ID, matchUpId: matchUp.matchUpId, outcome: win(1) };

    const result = engine.setMatchUpStatus({ ...params, returnOutcomeAccount: true });
    expect(result.success).toEqual(true);
    expect(result.outcomeAccount.request).toEqual({
      ...params,
      outcome: undefined,
      matchUpStatus: COMPLETED,
      winningSide: 1,
    });
    expect(result.outcomeAccount.events.map(({ type }: { type: string }) => type)).toEqual([
      'resultEntered',
      'participantPlaced',
    ]);

    const described = engine.describeOutcome({ outcomeAccount: result.outcomeAccount });
    expect(described.statements?.map(({ text }: { text: string }) => text)).toEqual([
      'Main, Semifinal, match 1: Participant A defeated Participant B, 6-1 6-2.',
      'Participant A advances to Main, Final, match 1, side 1.',
    ]);
    const [winner] = (matchUp.sides ?? []).map((side) => side.participant?.participantName);
    expect(engine.describeOutcome({ outcomeAccount: result.outcomeAccount, withNames: true }).text).toContain(
      `${winner} advances to Main, Final`,
    );

    // not asked for: the result is as it always was
    const [, other] = matchUps();
    const plain = engine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId: other.matchUpId, outcome: win(2) });
    expect(plain.success).toEqual(true);
    expect(plain.outcomeAccount).toBeUndefined();
    // a refusal carries no account
    const refused = engine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId: 'none', returnOutcomeAccount: true });
    expect(refused.error).toBeDefined();
    expect(refused.outcomeAccount).toBeUndefined();
  });

  it('accounts for a line of a dual through the same option', () => {
    const { matchUps } = setUp({ drawType: SINGLE_ELIMINATION, drawSize: 4 }, true);
    const dual = matchUps().find((matchUp) => matchUp.tieMatchUps && matchUp.roundNumber === 1);
    const [line] = (dual?.tieMatchUps ?? []).filter((candidate) => candidate.matchUpType === SINGLES_MATCHUP);
    const result = engine.setMatchUpStatus({
      returnOutcomeAccount: true,
      matchUpId: line.matchUpId,
      outcome: win(1),
      drawId: DRAW_ID,
    });
    expect(result.success).toEqual(true);
    expect(engine.describeOutcome({ outcomeAccount: result.outcomeAccount }).statements).toEqual([
      { eventId: 1, text: 'Main, Semifinal, match 1, Singles 1: Participant A defeated Participant B, 6-1 6-2.' },
      { eventId: 2, text: 'Main, Semifinal, match 1 now stands at 1-0.' },
    ]);
  });

  it('refuses what is not an account', () => {
    // @ts-expect-error an account is required
    expect(describeOutcome({}).error).toEqual(INVALID_VALUES);
  });
});

// Two readings made by hand: what the account says of a record does not depend on which writer produced it.
describe('a line-up that is not with its team', () => {
  const dual = (matchUpId: string, sides: MatchUpState['sides'], links: Partial<MatchUpState> = {}): MatchUpState => ({
    structureName: 'Main',
    structureId: 'main',
    roundPosition: 1,
    roundNumber: matchUpId === 'final' ? 2 : 1,
    matchUpId,
    sides,
    ...links,
  });
  const teamOf = { a1: 'teamA', a2: 'teamA', b1: 'teamB', b2: 'teamB' };
  const reading = (final: MatchUpState['sides'], semi: Partial<MatchUpState> = {}): OutcomeSnapshot => ({
    matchUps: {
      semi: dual(
        'semi',
        [
          { sideNumber: 1, participantId: 'teamA', lineUp: ['a1', 'a2'] },
          { sideNumber: 2, participantId: 'teamB', lineUp: ['b1', 'b2'] },
        ],
        { winnerMatchUpId: 'final', ...semi },
      ),
      final: dual('final', final),
    },
    groups: {},
    teamOf,
  });
  const won: Partial<MatchUpState> = { matchUpStatus: COMPLETED, winningSide: 1, score: '2-0', scoreSide2: '0-2' };
  const said = (before: OutcomeSnapshot, after: OutcomeSnapshot) =>
    describeOutcome({
      outcomeAccount: outcomeAccount({ before, after, request: { matchUpId: 'semi' } }),
    }).statements?.map(({ text }) => text);

  it('is said when it stands beside another team', () => {
    const before = reading([{ sideNumber: 1 }, { sideNumber: 2 }]);
    const after = reading([{ sideNumber: 1, participantId: 'teamA', lineUp: ['b1', 'b2'] }, { sideNumber: 2 }], won);
    expect(said(before, after)).toEqual([
      'Main, round 1, match 1: Participant A defeated Participant B, 2-0.',
      'Participant A advances to Main, round 2, match 1, side 1.',
      "Participant B's line-up (2 players) stands on side 1 of Main, round 2, match 1, where Participant A is seated.",
    ]);
  });

  it('is said when it is left behind on an empty side', () => {
    const before = reading([{ sideNumber: 1, participantId: 'teamA', lineUp: ['a1', 'a2'] }, { sideNumber: 2 }], won);
    const kept = reading([{ sideNumber: 1, lineUp: ['a1', 'a2'] }, { sideNumber: 2 }]);
    const gone = reading([{ sideNumber: 1 }, { sideNumber: 2 }]);
    // taken away with its team: nothing to say of the line-up
    expect(said(before, gone)).toEqual([
      'The result of Main, round 1, match 1 was removed (it was 2-0).',
      'Participant A was withdrawn from Main, round 2, match 1, side 1.',
    ]);
    // still there: the team left and its line-up did not
    expect(said(before, kept)).toEqual([
      'The result of Main, round 1, match 1 was removed (it was 2-0).',
      'Participant A was withdrawn from Main, round 2, match 1, side 1.',
      "Participant A's line-up (2 players) is still on side 1 of Main, round 2, match 1, where no team is seated.",
    ]);
  });

  it('says a team that changes sides once, and not as a withdrawal and a fresh advance', () => {
    const before = reading([{ sideNumber: 1, participantId: 'teamA' }, { sideNumber: 2 }], won);
    const after = reading([{ sideNumber: 1 }, { sideNumber: 2, participantId: 'teamA' }], won);
    expect(said(before, after)).toEqual(['Participant A is now on side 2 of Main, round 2, match 1 (was side 1).']);
  });

  it('says a line-up edit that keeps the same players on other lines', () => {
    const seated = (lineUpAssignments: string): MatchUpState['sides'] => [
      { sideNumber: 1, participantId: 'teamA', lineUp: ['a1', 'a2'], lineUpAssignments },
      { sideNumber: 2 },
    ];
    expect(said(reading(seated('a1:singles:1|a2:singles:2')), reading(seated('a1:singles:2|a2:singles:1')))).toEqual([
      "Participant A's line-up on side 1 of Main, round 2, match 1 was rearranged.",
    ]);
  });

  it('names the matchUp a participant came from by the link they took', () => {
    // the team sits in two matchUps that feed the final; only the one it won sends its winner there
    const lost: Partial<MatchUpState> = { matchUpStatus: COMPLETED, winningSide: 2, score: '0-2', scoreSide2: '2-0' };
    const other = (state: Partial<MatchUpState>): MatchUpState => ({
      ...dual('other', [
        { sideNumber: 1, participantId: 'teamA' },
        { sideNumber: 2, participantId: 'teamC' },
      ]),
      structureName: 'Consolation',
      loserMatchUpId: 'final',
      ...state,
    });
    const before = reading([{ sideNumber: 1 }, { sideNumber: 2 }]);
    const after = reading([{ sideNumber: 1, participantId: 'teamA' }, { sideNumber: 2 }]);
    before.matchUps = { ...before.matchUps, other: other({}) };
    after.matchUps = { ...after.matchUps, other: other(lost) };
    const account = outcomeAccount({ before, after, request: { matchUpId: 'other' } });
    const placed = account.events.find((event) => event.type === 'participantPlaced');
    expect(placed).toMatchObject({ link: 'loser', from: { matchUpId: 'other' } });
    expect(describeOutcome({ outcomeAccount: account }).statements?.map(({ text }) => text)).toEqual([
      'Consolation, round 1, match 1: Participant A defeated Participant B, 2-0.',
      'Participant B moves to Main, round 2, match 1, side 1 as the loser of Consolation, round 1, match 1.',
    ]);
  });
});
