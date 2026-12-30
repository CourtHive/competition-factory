import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getTournamentRecords } from '@Global/state/globalState';

import { resolveTieFormat } from '@courthive/competition-catalogue';
import type { Tournament } from '@Types/tournamentTypes';
import { afterEach, expect, it, vi } from 'vitest';
import { createSeededRandom } from '@Tools/prng';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

type Setup = 'produced default' | 'ordinary feeder' | 'no landing sides' | 'no draw line-ups';
const getRecord = () => Object.values(getTournamentRecords())[0] as Tournament;

function fixture(setup: Setup) {
  const random = Math.random;
  Math.random = createSeededRandom(1);
  try {
    engine.reset();
    setClock('2026-10-25T00:00:00.000Z');

    const drawId = 'd';
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawSize: 8,
          participantsCount: 7,
          eventType: 'TEAM',
          drawType: 'FEED_IN_CHAMPIONSHIP',
          tieFormat: resolveTieFormat('USTA_COLLEGE'),
        },
      ],
      nonRandom: 1,
      setState: true,
    });
    if (setup !== 'no draw line-ups') {
      expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    }
    const structures = () => getRecord().events![0].drawDefinitions![0].structures!;
    const previous = matchUpsOf(structures()[0])!.find((m) => m.roundNumber === 1 && m.roundPosition === 3)!;
    expect(
      playFixtureResult({
        drawId,
        matchUpId: previous.matchUpId,
        propagateExitStatus: true,
        outcome: { winningSide: 2, matchUpStatus: setup === 'ordinary feeder' ? 'COMPLETED' : 'DEFAULTED' },
      }).success,
    ).toBe(true);
    const stored = structuredClone(getRecord());
    const [main, consolation] = stored.events![0].drawDefinitions![0].structures!;
    const source = matchUpsOf(main)!.find((m) => m.roundNumber === 1 && m.roundPosition === 4)!;
    const recipient = matchUpsOf(consolation)!.find((m) => m.roundNumber === 2 && m.roundPosition === 2)!;
    if (setup !== 'no landing sides') {
      const storedSides = [
        { sideNumber: 1, drawPosition: 3, displaySideNumber: 1 },
        { sideNumber: 2, drawPosition: 7, displaySideNumber: 2 },
      ];
      recipient.sides = storedSides;
    }
    return { stored, drawId, matchUpId: source.matchUpId, recipientId: recipient.matchUpId };
  } finally {
    Math.random = random;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});
it.each<Setup>(['produced default', 'ordinary feeder', 'no landing sides', 'no draw line-ups'])(
  'assigns the linked team line-up on %s',
  (setup) => {
    const { stored, drawId, matchUpId, recipientId } = fixture(setup);
    {
      engine.setState(structuredClone(stored), true);

      setClock('2026-10-26T00:00:00.000Z');
      const before = matchUpsOf(stored.events![0].drawDefinitions![0].structures![1])!.find(
        (match) => match.roundNumber === 1 && match.roundPosition === 2,
      )!;
      const whole = vi.spyOn(recording, 'recordWholeCall');
      const params = { drawId, matchUpId, propagateExitStatus: true, outcome: { winningSide: 2 } };
      expect((setup === 'no draw line-ups' ? enterManualWinner(params) : playFixtureResult(params)).success).toBe(true);
      const draw = getRecord().events![0].drawDefinitions![0];
      const next = matchUpsOf(draw.structures![1])!.find((m) => m.matchUpId === recipientId)!;
      const members = next.sides?.find((side) => side.sideNumber === 2)?.lineUp?.length ?? 0;
      expect(!!next.drawPositions?.includes(7)).toBe(setup !== 'ordinary feeder');
      expect(members).toBe(setup === 'produced default' ? 6 : 0);
      if (setup !== 'ordinary feeder') {
        const receiver = matchUpsOf(draw.structures![1])!.find((match) => match.matchUpId === before.matchUpId)!;
        expect(whole).not.toHaveBeenCalled();
        expect(before.winningSide).toBeUndefined();
        expect(receiver.matchUpStatus).toBe('DEFAULTED');
        expect(receiver.winningSide).toBe(2);
        expect(receiver.drawPositions).toEqual([6, 7]);
        expect(receiver.sideExitProvenance).toStrictEqual(before.sideExitProvenance);
        expect(receiver.tieMatchUps).toStrictEqual(before.tieMatchUps);
      }
    }
  },
);
