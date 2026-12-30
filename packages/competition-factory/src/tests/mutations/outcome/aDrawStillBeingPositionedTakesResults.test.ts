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
import { FIRST_MATCH_LOSER_CONSOLATION, MAIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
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

  function refused(matchUpId: string, outcome: MatchUpOutcome) {
    const before = structuredClone(storedRecord());
    const notice = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice, [MODIFY_POSITION_ASSIGNMENTS]: notice } });
    const response = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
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
