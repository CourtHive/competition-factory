import POLICY_SCORING_DEFAULT from '@Fixtures/policies/POLICY_SCORING_DEFAULT';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/matchUpTypes';
import { SCORE, STATUS } from '@Constants/matchUpActionConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  CANCELLED,
  NOT_PLAYED,
  IN_PROGRESS,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  COMPLETED,
  DEFAULTED,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

/**
 * Unless a policy requires every position to be assigned first, a match whose two players are placed takes a
 * result while other positions of the draw are still empty. The result does what it does in a complete draw.
 */
const drawId = 'still-being-positioned';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

const policies = [
  ['no scoring policy', undefined],
  ['the default scoring policy', POLICY_SCORING_DEFAULT],
  [
    'a policy that says positions need not all be assigned',
    { [POLICY_TYPE_SCORING]: { requireAllPositionsAssigned: false } },
  ],
] as const;

const scored = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-1 2-1', matchUpStatus: RETIRED, winningSide }).outcome;
const results: [string, (winningSide: number) => MatchUpOutcome][] = [
  ['a scored result', scored],
  ['a retirement', retired],
  ['a walkover', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a default', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
];

const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    matches().find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );

function open(drawType: string, policyDefinitions?: object, eventType?: typeof TEAM) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, automated: false, ...(eventType && { eventType }) }],
    policyDefinitions,
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  const { drawDefinition, event } = engine.getEvent({ drawId });
  const structureId = defined(drawDefinition?.structures?.find((structure) => structure.stage === MAIN)).structureId;
  const participantIds = defined(event?.entries).map((entry) => entry.participantId);
  return (drawPositions: number[]) => {
    for (const drawPosition of drawPositions) {
      const participantId = participantIds[drawPosition - 1];
      const result = engine.assignDrawPosition({ participantId, drawPosition, structureId, drawId });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    }
  };
}

/** what every match holds, read by place */
const standing = () =>
  matches()
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
      players: m.sides?.map((side) => side.participantId),
      scored: m.score?.scoreStringSide1 ?? '',
      status: m.matchUpStatus,
      winner: m.winningSide,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

describe.each([SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION])('%s', (drawType) => {
  describe.each(policies)('under %s', (_policy, policyDefinitions) => {
    describe.each(results)('%s', (_name, outcome) => {
      it.each([1, 2])('is accepted with six positions still empty, and side %i goes on', (winningSide) => {
        const assign = open(drawType, policyDefinitions);
        assign([1, 2]);
        const first = main(1, 1);
        const players = defined(first.sides).map((side) => defined(side.participantId));

        const result = engine.setMatchUpStatus({ drawId, matchUpId: first.matchUpId, outcome: outcome(winningSide) });

        expect(result.error).toBeUndefined();
        expect(result.success).toBe(true);
        expect(drawInvariants(storedRecord())).toEqual([]);
        const entered = main(1, 1);
        expect(entered.matchUpStatus).toBe(outcome(winningSide).matchUpStatus ?? COMPLETED);
        expect(entered.winningSide).toBe(winningSide);
        // the winner is in the second round, with nobody yet opposite
        expect(
          main(2, 1)
            .sides?.map((side) => side.participantId)
            .filter(Boolean),
        ).toEqual([players[winningSide - 1]]);
        // the loser is in no other match of the first structure
        const loser = players[2 - winningSide];
        const elsewhere = matches().filter(
          (m) => m.stage === MAIN && m.matchUpId !== first.matchUpId && m.sides?.some((s) => s.participantId === loser),
        );
        expect(elsewhere).toEqual([]);
        // the rest of the first round is untouched and still waits for its players
        for (const roundPosition of [2, 3, 4]) {
          const waiting = main(1, roundPosition);
          expect(waiting.matchUpStatus).toBe(TO_BE_PLAYED);
          expect(waiting.sides?.some((side) => side.participantId)).toBe(false);
        }
      });

      it('leaves the same draw whether the other positions are filled before or after it', () => {
        const [before, after] = [true, false].map((filledFirst) => {
          const assign = open(drawType, policyDefinitions);
          assign([1, 2]);
          if (filledFirst) assign([3, 4, 5, 6, 7, 8]);
          const entered = engine.setMatchUpStatus({ drawId, matchUpId: main(1, 1).matchUpId, outcome: outcome(1) });
          expect(entered.success, JSON.stringify(entered.error)).toBe(true);
          if (!filledFirst) assign([3, 4, 5, 6, 7, 8]);
          expect(drawInvariants(storedRecord())).toEqual([]);
          return standing();
        });
        expect(after).toStrictEqual(before);
      });
    });

    it('takes the next result as the neighbouring players are placed', () => {
      const assign = open(drawType, policyDefinitions);
      assign([1, 2]);
      expect(engine.setMatchUpStatus({ drawId, matchUpId: main(1, 1).matchUpId, outcome: scored(1) }).success).toBe(
        true,
      );
      assign([3, 4]);
      expect(engine.setMatchUpStatus({ drawId, matchUpId: main(1, 2).matchUpId, outcome: scored(2) }).success).toBe(
        true,
      );
      const next = main(2, 1);
      expect(next.sides?.every((side) => side.participantId)).toBe(true);
      // and the two winners can play each other, four positions still empty
      expect(engine.setMatchUpStatus({ drawId, matchUpId: next.matchUpId, outcome: scored(1) }).success).toBe(true);
      expect(main(2, 1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
      expect(drawInvariants(storedRecord())).toEqual([]);
    });
  });
});

describe('requiring all positions before recording a result', () => {
  const required = { requireAllPositionsAssigned: true };
  const policy = (scoring: object) => ({ [POLICY_TYPE_SCORING]: scoring });
  const scopes = [
    ['policy', required],
    ['stage', { stage: { [MAIN]: required } }],
    ['sequence', { stage: { [MAIN]: { stageSequence: { 1: required } } } }],
  ] as const;

  function refused(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
    const before = structuredClone(storedRecord());
    const notice = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice, [MODIFY_POSITION_ASSIGNMENTS]: notice } });
    const response = engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome,
      ...(propagateExitStatus !== undefined && { propagateExitStatus }),
    });
    expect(response.error).toEqual(MISSING_ASSIGNMENTS);
    expect(storedRecord()).toStrictEqual(before);
    expect(notice).not.toHaveBeenCalled();
  }

  it.each(scopes)('checks the whole structure at the %s level', (_, scoring) => {
    const assign = open(SINGLE_ELIMINATION, policy(scoring));
    assign([1, 2]);
    const matchUpId = main(1, 1).matchUpId;
    refused(matchUpId, scored(1));
    refused(matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    assign([3, 4, 5, 6, 7]);
    refused(matchUpId, { winningSide: 1 });
    assign([8]);
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
    expect(main(1, 1).winningSide).toBe(1);
  });

  it.each([undefined, true, false])(
    'checks a carried exit again when its status changes, propagation %s',
    (propagateExitStatus) => {
      open(FIRST_MATCH_LOSER_CONSOLATION)([1, 2]);
      const matchUpId = main(1, 1).matchUpId;
      const outcome = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
      expect(matches().some((m) => m.stage !== MAIN && m.matchUpStatus === WALKOVER)).toBe(true);
      expect(engine.attachPolicies({ policyDefinitions: policy(required) }).success).toBe(true);
      refused(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, propagateExitStatus);
    },
  );

  it('uses the container and every group in a round robin', () => {
    const assign = open(ROUND_ROBIN, policy({ stage: { [MAIN]: { stageSequence: { 1: required } } } }));
    assign([1, 2, 3, 4]);
    const match = defined(matches().find((m) => m.sides?.length === 2 && m.sides.every((s) => s.participantId)));
    const { matchUpId } = match;
    expect(match.readyToScore).toBe(false);
    expect(engine.matchUpActions({ drawId, matchUpId }).validActions?.some((action) => action.type === SCORE)).toBe(
      false,
    );
    refused(matchUpId, scored(1));
    assign([5, 6, 7, 8]);
    expect(engine.matchUpActions({ drawId, matchUpId }).validActions?.some((action) => action.type === SCORE)).toBe(
      true,
    );
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
    expect(matches().find((m) => m.matchUpId === matchUpId)?.winningSide).toBe(1);
    expect(drawInvariants(storedRecord())).toEqual([]);
  });

  it.each([1, 2])(
    'takes a result in a round robin container that is not the first of the main draw, required sequence %i',
    (sequence) => {
      const assign = open(ROUND_ROBIN, policy({ stage: { [MAIN]: { stageSequence: { [sequence]: required } } } }));
      assign([1, 2, 3, 4]);
      const container = defined(storedRecord().events?.[0].drawDefinitions?.[0].structures?.[0]);
      container.stageSequence = 2;
      const match = defined(matches().find((m) => m.sides?.length === 2 && m.sides.every((s) => s.participantId)));
      const { matchUpId } = match;
      const { validActions } = engine.matchUpActions({ drawId, matchUpId });
      expect(match.readyToScore).toBe(true);
      expect(validActions?.some((action) => action.type === SCORE)).toBe(true);
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
      expect(matches().find((m) => m.matchUpId === matchUpId)?.winningSide).toBe(1);
      expect(drawInvariants(storedRecord())).toEqual([]);
    },
  );

  it('checks the whole draw when a group is read directly and the event requires all positions', () => {
    open(ROUND_ROBIN)([1, 2, 3, 4]);
    const { eventId } = defined(engine.getEvent({ drawId }).event);
    expect(engine.attachPolicies({ eventId, policyDefinitions: policy(required) }).success).toBe(true);
    const match = defined(matches().find((m) => m.sides?.length === 2 && m.sides.every((s) => s.participantId)));
    const { matchUpId, structureId } = match;
    expect(match.readyToScore).toBe(false);
    const group = engine.getAllStructureMatchUps({ drawId, structureId, inContext: true });
    expect(group.matchUps?.find((m) => m.matchUpId === matchUpId)?.readyToScore).toBe(false);
    expect(engine.matchUpActions({ drawId, matchUpId }).validActions?.some((a) => a.type === SCORE)).toBe(false);
    refused(matchUpId, scored(1));
    expect(
      engine.attachPolicies({ drawId, policyDefinitions: policy({ requireAllPositionsAssigned: false }) }).success,
    ).toBe(true);
    expect(matches().find((m) => m.matchUpId === matchUpId)?.readyToScore).toBe(true);
    expect(engine.matchUpActions({ drawId, matchUpId }).validActions?.some((a) => a.type === SCORE)).toBe(true);
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
  });

  it('checks the submitted result in the main draw and lets its loser enter an incomplete structure', () => {
    const play = (requireAllPositionsAssigned: boolean) => {
      open(FIRST_MATCH_LOSER_CONSOLATION, policy({ requireAllPositionsAssigned }))([1, 2, 3, 4, 5, 6, 7, 8]);
      const states: ReturnType<typeof standing>[] = [];
      for (const roundPosition of [1, 2]) {
        const matchUpId = main(1, roundPosition).matchUpId;
        const outcome = roundPosition === 1 ? ({ matchUpStatus: WALKOVER, winningSide: 1 } as const) : scored(2);
        const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
        const receiver = defined(matches().find((m) => m.stage !== MAIN && m.matchUpStatus === WALKOVER));
        expect(!!receiver.winningSide).toBe(roundPosition === 2);
        expect(drawInvariants(storedRecord())).toEqual([]);
        states.push(standing());
      }
      return states;
    };
    expect(play(true)).toStrictEqual(play(false));
  });

  it.each([ABANDONED, CANCELLED, NOT_PLAYED, TO_BE_PLAYED] as const)(
    'allows %s alone while the draw is being filled',
    (matchUpStatus) => {
      open(SINGLE_ELIMINATION, policy(required))([1, 2]);
      const matchUpId = main(1, 1).matchUpId;
      const { validActions } = engine.matchUpActions({ drawId, matchUpId });
      expect(validActions?.some((a) => a.type === STATUS)).toBe(true);
      expect(validActions?.some((a) => a.type === SCORE)).toBe(false);
      const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus } });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
      expect(main(1, 1).matchUpStatus).toBe(matchUpStatus);
      expect(main(2, 1).sides?.some((s) => s.participantId)).toBe(false);
    },
  );

  it('requires positions for unfinished scores and exits without a winner', () => {
    open(SINGLE_ELIMINATION, policy(required))([1, 2]);
    const matchUpId = main(1, 1).matchUpId;
    refused(matchUpId, {
      matchUpStatus: IN_PROGRESS,
      score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 0 }] },
    });
    for (const matchUpStatus of [DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const) refused(matchUpId, { matchUpStatus });
  });

  it('can abandon all remaining matches in a partly positioned draw', () => {
    open(SINGLE_ELIMINATION, policy(required))([1, 2]);
    const result = engine.abandonTournamentMatchUps({ drawIds: [drawId] });
    expect(result).toMatchObject({ success: true, abandoned: 7 });
    expect(matches().every((m) => m.matchUpStatus === ABANDONED)).toBe(true);
  });

  it('uses the dual’s structure for a line', () => {
    const assign = open(SINGLE_ELIMINATION, policy(required), TEAM);
    assign([1, 2]);
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const line = defined(main(1, 1).tieMatchUps?.[0]);
    refused(line.matchUpId, { winningSide: 1 });
    assign([3, 4, 5, 6, 7, 8]);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
  });

  it.each(['bye', 'qualifier'])('counts a %s as an assigned position', (kind) => {
    open(SINGLE_ELIMINATION, policy(required))([1, 2, 3, 4, 5, 6, 7]);
    const { structureId, matchUpId } = main(1, 1);
    const slot = { drawPosition: 8, structureId, drawId };
    const placed =
      kind === 'bye' ? engine.assignDrawPositionBye(slot) : engine.assignDrawPosition({ ...slot, qualifier: true });
    expect(placed.success).toBe(true);
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
  });

  it('allows another sequence and still allows a clear after the requirement is applied', () => {
    const other = { stage: { [MAIN]: { stageSequence: { 2: required } } } };
    open(SINGLE_ELIMINATION, policy(other))([1, 2]);
    const matchUpId = main(1, 1).matchUpId;
    const before = standing();
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
    expect(engine.attachPolicies({ policyDefinitions: policy(required), allowReplacement: true }).success).toBe(true);
    refused(matchUpId, scored(2));
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } }).success).toBe(true);
    expect(standing()).toStrictEqual(before);
  });
});
