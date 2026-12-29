import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import { expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DEFAULTED, DOUBLE_WALKOVER, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

const drawId = 'lines-and-exits';
const tieFormat = {
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};
const { outcome: won } = mocks.generateOutcomeFromScoreString({
  matchUpFormat: FORMAT_STANDARD,
  scoreString: '6-1 6-1',
  winningSide: 1,
});
const all = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    all().find(
      (m) => m.tieMatchUps && m.stage === 'MAIN' && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    ),
  );
const standing = () =>
  all().map((m) => [
    m.matchUpId,
    m.matchUpStatus,
    m.winningSide,
    m.score?.scoreStringSide1,
    m.sides?.map((side) => [side.participantId, !!side.bye]),
    Object.keys(m.sideExitProvenance ?? {}),
  ]);
const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus: boolean) =>
  expect(playFixtureResult({ propagateExitStatus, matchUpId, outcome, drawId }).error).toBeUndefined();

function draw(drawType: string) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType: TEAM, tieFormat } as any],
    nonRandom: 1,
    setState: true,
  });
  attachTeamLineUps(drawId);
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
}

const DRAW_TYPES = [
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
];

it.each(
  DRAW_TYPES.flatMap((drawType) =>
    ([WALKOVER, DEFAULTED] as const).flatMap((status) => [
      { drawType, status, carriers: 1 },
      { drawType, status, carriers: 2 },
    ]),
  ),
)('$drawType: lines two teams play take back the $status carried by $carriers of them', (each) => {
  const { drawType, status, carriers } = each;
  const played = (carries: boolean) => {
    draw(drawType);
    for (const position of [1, 2])
      enter(main(1, position).matchUpId, { matchUpStatus: status, winningSide: 1 }, carries && position <= carriers);
    const losers = [1, 2].map((position) => defined(main(1, position).sides?.[1].participantId));
    const meeting = defined(
      all().find(
        (m) => m.tieMatchUps && losers.every((loser) => m.sides?.some((side) => side.participantId === loser)),
      ),
    );
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    // an exit that gave the match a winner stands until its lines decide it
    const lines = defined(meeting.tieMatchUps).slice(0, carriers === 1 ? 2 : 1);
    for (const line of lines) enter(line.matchUpId, won, true);
    expect(recorded).not.toHaveBeenCalled();
    recorded.mockRestore();
    expect(all().find((m) => m.matchUpId === meeting.matchUpId)?.matchUpStatus).toBe(
      carriers === 1 ? COMPLETED : IN_PROGRESS,
    );
    return standing();
  };
  expect(played(true)).toEqual(played(false));
});

it.each(DRAW_TYPES.flatMap((drawType) => ([WALKOVER, DOUBLE_WALKOVER] as const).map((line) => ({ drawType, line }))))(
  '$drawType: a $line on a line changes nothing else where an exit came before both teams',
  ({ drawType, line }) => {
    draw(drawType);
    enter(main(1, 1).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, true);
    enter(main(1, 2).matchUpId, { winningSide: 1 }, true);
    const target = main(2, 1);
    expect(target.matchUpStatus).toBe(WALKOVER);
    const { matchUpId } = defined(target.tieMatchUps)[0];
    const before = standing().filter(([id]) => id !== matchUpId);
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    enter(matchUpId, { matchUpStatus: line, ...(line === WALKOVER && { winningSide: 2 }) }, true);
    expect(recorded).not.toHaveBeenCalled();
    recorded.mockRestore();
    expect(standing().filter(([id]) => id !== matchUpId)).toEqual(before);
    expect(all().find((m) => m.matchUpId === matchUpId)?.matchUpStatus).toBe(line);
  },
);

it.each(
  DRAW_TYPES.flatMap((drawType) => [
    { drawType, line: { ...won, winningSide: 1 } as MatchUpOutcome, refused: true },
    { drawType, line: { matchUpStatus: DOUBLE_WALKOVER } as MatchUpOutcome, refused: false },
  ]),
)('$drawType: an exit entered again is not carried over a line somebody won: refused $refused', (each) => {
  const { drawType, line, refused } = each;
  draw(drawType);
  const exit = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
  for (const position of [1, 2]) enter(main(1, position).matchUpId, exit, false);
  const losers = [1, 2].map((position) => defined(main(1, position).sides?.[1].participantId));
  const meeting = defined(
    all().find((m) => m.tieMatchUps && losers.every((loser) => m.sides?.some((side) => side.participantId === loser))),
  );
  enter(defined(meeting.tieMatchUps)[0].matchUpId, line, false);
  const before = structuredClone(engine.getTournament().tournamentRecord);
  const result = engine.setMatchUpStatus({
    matchUpId: main(1, 1).matchUpId,
    propagateExitStatus: true,
    outcome: exit,
    drawId,
  });
  if (refused) {
    expect(result.error).toEqual(CANNOT_CHANGE_OUTCOME);
    expect(engine.getTournament().tournamentRecord).toEqual(before);
  } else {
    expect(result.success).toBe(true);
    expect(all().find((m) => m.matchUpId === meeting.matchUpId)?.matchUpStatus).toBe(WALKOVER);
  }
});
