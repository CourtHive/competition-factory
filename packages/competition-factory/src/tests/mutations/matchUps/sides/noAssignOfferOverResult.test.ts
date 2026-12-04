import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ASSIGN_PARTICIPANT, SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { DEFAULTED, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { AD_HOC, LADDER, SWISS } from '@Constants/drawDefinitionConstants';
import { REMOVE_PARTICIPANT } from '@Constants/matchUpActionConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';

/**
 * **ASSIGN_PARTICIPANT and ALTERNATE are not offered on a matchUp that holds a result.** Found by randomized testing.
 *
 * In AD_HOC (SWISS included) and LADDER draws, `matchUpActions` offered both on a completed, scored or decided matchUp.
 * Called with a chosen participant, the offer replaced the player on that side and kept the result, so the result was
 * credited to someone who did not play it. REMOVE_PARTICIPANT is already withheld there; the assignments now follow the
 * same rule. Before any result, an empty or a filled side keeps its offers.
 *
 * The contract: every side action offered, called with its own payload and a chosen candidate, succeeds and leaves the
 * draw without inconsistencies or invariant violations.
 */
const ASSIGNMENTS = [ASSIGN_PARTICIPANT, ALTERNATE];
const SIDE_ACTIONS = new Set([ASSIGN_PARTICIPANT, ALTERNATE, REMOVE_PARTICIPANT, SWAP_PARTICIPANTS]);
const drawId = 'd';

function expectClean(label: string) {
  const drawDefinition = getDrawDefinition(drawId);
  const { inconsistencies } = getDrawInconsistencies({ drawDefinition, drawId });
  expect((inconsistencies ?? []).map(({ issueType }: any) => `${label}: ${issueType}`)).toEqual([]);
  const violations = getInvariantViolations({ matchUps: getDrawMatchUps(drawId), drawDefinition });
  expect(violations.map(({ rule }) => `${label}: ${rule}`)).toEqual([]);
}

function offeredTypes(matchUpId: string, sideNumber: number): string[] {
  const { validActions } = tournamentEngine.matchUpActions({ drawId, matchUpId, sideNumber });
  return (validActions ?? []).map((action: any) => action.type);
}

function sideActions(matchUpId: string, sideNumber: number): any[] {
  const { validActions } = tournamentEngine.matchUpActions({ drawId, matchUpId, sideNumber });
  return (validActions ?? []).filter((action: any) => SIDE_ACTIONS.has(action.type));
}

function outcomeOf(scoreString: string, extra: any = {}) {
  return { ...mocksEngine.generateOutcomeFromScoreString({ scoreString, ...extra }).outcome, ...extra };
}

/**
 * Six round-one matchUps with both sides filled and two alternates. The last matchUp is emptied, which frees two
 * entered participants for ASSIGN_PARTICIPANT; four of the rest are given a result and one is left unscored.
 */
function fixture(drawType: string) {
  setSubscriptions({});
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType, drawId, drawSize: 12, participantsCount: 12, alternatesCount: 2, roundsCount: 1, automated: true },
    ],
    nonRandom: 3,
    setState: true,
  });
  expect(generated.error).toBeUndefined();
  expect(getDrawDefinition(drawId).drawType).toEqual(drawType);

  const matchUpIds = tournamentEngine.allDrawMatchUps({ drawId }).matchUps.map((m: any) => m.matchUpId);
  expect(matchUpIds.length).toEqual(6);
  const [completed, inProgress, walkover, defaulted, unscored, emptied] = matchUpIds;

  for (const sideNumber of [1, 2]) {
    expect(tournamentEngine.removeMatchUpSideParticipant({ drawId, matchUpId: emptied, sideNumber }).success).toEqual(
      true,
    );
  }

  // before any result every side of every matchUp is offered both assignments
  for (const matchUpId of matchUpIds) {
    for (const sideNumber of [1, 2]) {
      expect(offeredTypes(matchUpId, sideNumber)).toEqual(expect.arrayContaining(ASSIGNMENTS));
    }
  }

  const results: [string, any][] = [
    [completed, outcomeOf('6-3 6-2', { winningSide: 1 })],
    [inProgress, outcomeOf('3-2', { matchUpStatus: IN_PROGRESS })],
    [walkover, outcomeOf('', { matchUpStatus: WALKOVER, winningSide: 1 })],
    [defaulted, outcomeOf('3-2', { matchUpStatus: DEFAULTED, winningSide: 2 })],
  ];
  for (const [matchUpId, outcome] of results) {
    const scored: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
    expect({ outcome, error: scored.error }).toEqual({ outcome, error: undefined });
  }
  expectClean(`${drawType} fixture`);

  return {
    withResult: { completed, inProgress, walkover, defaulted },
    withoutResult: { unscored, emptied },
    matchUpIds,
  };
}

describe.each([AD_HOC, SWISS, LADDER])('%s: side assignments and a result', (drawType) => {
  it('ASSIGN_PARTICIPANT and ALTERNATE are offered only where the matchUp holds no result', () => {
    const { withResult, withoutResult } = fixture(drawType);

    for (const [label, matchUpId] of Object.entries(withResult)) {
      const { matchUp } = tournamentEngine.findMatchUp({ drawId, matchUpId });
      expect(matchUp.sides.every((side: any) => side.participantId)).toEqual(true);
      for (const sideNumber of [1, 2]) {
        const types = offeredTypes(matchUpId, sideNumber);
        expect({ label, sideNumber, assign: types.includes(ASSIGN_PARTICIPANT) }).toEqual({
          label,
          sideNumber,
          assign: false,
        });
        expect({ label, sideNumber, alternate: types.includes(ALTERNATE) }).toEqual({
          label,
          sideNumber,
          alternate: false,
        });
        expect(types).not.toContain(REMOVE_PARTICIPANT);
      }
    }

    // a swap moves a participant into the other matchUp, so nobody from a matchUp holding a result is offered;
    // an empty side offers nobody either
    const resultParticipantIds = Object.values(withResult).flatMap((matchUpId) =>
      tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp.sides.map((side: any) => side.participantId),
    );
    for (const sideNumber of [1, 2]) {
      const swap = sideActions(withoutResult.unscored, sideNumber).find((a) => a.type === SWAP_PARTICIPANTS);
      const swappable: any[] = swap?.swappableParticipantIds ?? [];
      expect(swappable.filter((id) => !id || resultParticipantIds.includes(id))).toEqual([]);
    }

    for (const [label, matchUpId] of Object.entries(withoutResult)) {
      for (const sideNumber of [1, 2]) {
        expect({ label, sideNumber, types: offeredTypes(matchUpId, sideNumber) }).toEqual({
          label,
          sideNumber,
          types: expect.arrayContaining(ASSIGNMENTS),
        });
      }
    }
  });

  it('every offered side action, called with its payload and a chosen candidate, succeeds', () => {
    const { matchUpIds } = fixture(drawType);
    const snapshot = makeDeepCopy(getTournamentRecord(tournamentEngine.getTournamentId()), false, true);

    const restore = () => tournamentEngine.setState(makeDeepCopy(snapshot, false, true));

    let called = 0;
    for (const matchUpId of matchUpIds) {
      for (const sideNumber of [1, 2]) {
        // offers are read from the fixture, not from the record a previous call changed
        restore();
        for (const action of sideActions(matchUpId, sideNumber)) {
          const candidates = action.availableParticipantIds ?? action.swappableParticipantIds ?? [undefined];
          for (const candidate of candidates) {
            restore();
            const payload = makeDeepCopy(action.payload, false, true);
            if (action.type === SWAP_PARTICIPANTS) payload.participantIds.push(candidate);
            else if (candidate) payload.participantId = candidate;

            const label = `${drawType} ${action.type} matchUp ${matchUpIds.indexOf(matchUpId)} side ${sideNumber} ${candidate}`;
            const result: any = tournamentEngine[action.method](payload);
            expect({ label, error: result.error }).toEqual({ label, error: undefined });
            expect(result.success).toEqual(true);
            expectClean(label);
            called += 1;
          }
        }
      }
    }
    expect(called).toBeGreaterThan(0);
  });
});
