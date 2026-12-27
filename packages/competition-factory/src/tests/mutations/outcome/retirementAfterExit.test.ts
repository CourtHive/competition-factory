import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';
import { WALKOVER, RETIRED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
const retirement = { matchUpStatus: RETIRED, winningSide: 2 } as const;
const walkover = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
const draws = [
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
] as const;
const neighbours = [
  ['open', undefined],
  ['retired', { winningSide: 1, matchUpStatus: RETIRED }],
  ['played', { winningSide: 1 }],
  ['walkover', { winningSide: 1, matchUpStatus: WALKOVER }],
] as const;

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

describe.each([SINGLES, DOUBLES])('retirement after a carried walkover in %s', (eventType) => {
  describe.each(draws)('%s', (drawType) => {
    it.each(neighbours)(
      'withdraws the earlier award unless both retirement flags carry it, neighbour %s',
      (_, neighbour) => {
        setClock(frozenInstant);
        const drawProfiles = [{ eventType, drawId, drawSize: 8, drawType }];
        expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 1, setState: true }).success).toBe(true);
        const structureName = storedRecord().events![0].drawDefinitions![0].structures![0].structureName;
        const at = (roundPosition: number) => findTarget({ roundNumber: 1, roundPosition, structureName });
        const source = at(4);
        const target = stored(source).loserMatchUpId!;
        if (neighbour)
          expect(
            engine.setMatchUpStatus({ drawId, matchUpId: at(3), outcome: { ...neighbour }, propagateExitStatus: false })
              .success,
          ).toBe(true);
        const start = structuredClone(storedRecord());
        const recorder = vi.spyOn(recording, 'recordWholeCall');
        const old = vi.spyOn(writer, 'setMatchUpState');
        for (const policy of [false, true]) {
          const play = (outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
            const prepared = structuredClone(storedRecord());
            const params = {
              drawId,
              matchUpId: source,
              outcome,
              propagateRetirementAsExit: policy,
              policyDefinitions: { scoring: { propagateRetirementAsExit: policy } },
              ...(propagateExitStatus !== undefined && { propagateExitStatus }),
            };
            const call = playCall({ prepared, params });
            expect(call.result.success, JSON.stringify(call.result)).toBe(true);
            assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
            return snapshot().record;
          };
          expect(engine.setState(structuredClone(start)).success).toBe(true);
          play(walkover, true);
          expect(stored(target).matchUpStatus).toBe(WALKOVER);
          const awarded = structuredClone(storedRecord());
          for (const flag of [undefined, false, true]) {
            expect(engine.setState(structuredClone(awarded)).success).toBe(true);
            const actual = play(retirement, flag);
            const carried = policy && flag;
            expect.soft(stored(target).matchUpStatus).toBe(carried ? WALKOVER : TO_BE_PLAYED);
            if (!carried) expect.soft(stored(target)).not.toHaveProperty('sideExitProvenance');
            expect(engine.setState(structuredClone(start)).success).toBe(true);
            const fresh = play(retirement, flag);
            expect.soft(actual).toStrictEqual(fresh);
          }
        }
        expect(recorder.mock.calls).toHaveLength(0);
        expect(old.mock.calls).toHaveLength(0);
      },
    );
  });
});
