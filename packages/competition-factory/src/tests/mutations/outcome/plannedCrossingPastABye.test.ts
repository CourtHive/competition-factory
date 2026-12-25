import { compareCrossingSaved } from '@Tests/testHarness/outcome/compareCrossing';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterAll, afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';

/**
 * A loser arrives across a link where a carried exit waits, and is awarded it. The exit's own loser then crosses the
 * next link (`planWinnerArrivals`), here where a BYE stands: opposite the seat they take, so they go on through it and
 * the exit waits in the matchUp beyond; or opposite the seat past that one, which stays as it was.
 *
 * Each crossing is played planned and compared with a saved expectation (`saved/plannedCrossingPastABye.json`),
 * taken from a control run with the entire resolver withheld. That run's temporary BYEs can create extra stamps and
 * notices, so the final decisions and delivery are checked. The control run is played only when the expectations are
 * saved (`OUTCOME_SAVE_EXPECTATIONS=1`).
 */
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'crossing-past-a-bye';
const saved = savedExpectations<{ recorded?: number }>('plannedCrossingPastABye');
afterAll(() => saved.close());

const allMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps as any[];
const matchUpAt = (address: string) =>
  allMatchUps().find((m) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}` === address);

type Entry = [address: string, outcome: { winningSide?: number; matchUpStatus?: string }];
type Scenario = {
  expected: Record<string, { matchUpStatus: string; carriedSides: string[] }>;
  participantsCount: number;
  propagatesBye: boolean;
  drawType: string;
  drawSize: number;
  before: Entry[];
  call: Entry;
};

const walkover = (winningSide: number) => ({ matchUpStatus: WALKOVER, winningSide });

const SCENARIOS: [string, Scenario][] = [
  [
    'a BYE opposite the seat, the exit waiting in the matchUp beyond',
    {
      expected: {
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'South|2|1': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
      },
      before: [['East|1|3', walkover(2)]],
      call: ['East|1|4', { winningSide: 2 }],
      participantsCount: 14,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'a BYE opposite the seat in the last round of its structure',
    {
      expected: { 'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] } },
      before: [['East|1|3', walkover(2)]],
      call: ['East|1|4', { winningSide: 2 }],
      participantsCount: 7,
      propagatesBye: true,
      drawType: OLYMPIC,
      drawSize: 8,
    },
  ],
  [
    'a BYE opposite the seat past the one taken',
    {
      expected: {
        'South|1|2': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
        'Southeast|1|1': { matchUpStatus: BYE, carriedSides: [] },
        'South|2|1': { matchUpStatus: TO_BE_PLAYED, carriedSides: [] },
      },
      before: [['East|1|6', walkover(1)]],
      call: ['East|1|5', { winningSide: 2 }],
      participantsCount: 15,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'two BYEs passed, the second matchUp holding a blank score from an exit taken back',
    {
      expected: {
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'South|2|1': { matchUpStatus: BYE, carriedSides: ['1'] },
      },
      before: [
        ['East|1|4', walkover(1)],
        ['East|1|3', walkover(1)],
        ['East|1|3', { matchUpStatus: TO_BE_PLAYED }],
      ],
      call: ['East|1|3', { winningSide: 1 }],
      participantsCount: 13,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'a BYE opposite the seat in the last round, its matchUp holding a blank score from an exit taken back',
    {
      expected: { 'South|1|1': { matchUpStatus: BYE, carriedSides: ['1'] } },
      before: [
        ['East|1|3', { matchUpStatus: DOUBLE_DEFAULT }],
        ['East|1|2', walkover(1)],
        ['East|1|1', walkover(2)],
        ['East|1|4', { winningSide: 2 }],
        ['East|1|2', { matchUpStatus: TO_BE_PLAYED }],
      ],
      call: ['East|1|2', { winningSide: 2 }],
      participantsCount: 8,
      propagatesBye: false,
      drawType: OLYMPIC,
      drawSize: 8,
    },
  ],
  [
    'the arrival awarded two waiting exits, whose losers both cross',
    {
      expected: {
        'Southwest|1|1': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'South|2|1': { matchUpStatus: BYE, carriedSides: ['1'] },
      },
      before: [
        ['East|1|4', walkover(1)],
        ['East|1|7', walkover(1)],
        ['East|1|2', walkover(1)],
        ['East|2|4', walkover(1)],
        ['East|2|1', walkover(2)],
      ],
      call: ['East|1|3', { winningSide: 1 }],
      participantsCount: 13,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'the arrival awarded a second waiting exit in the final, which sends nobody on',
    {
      expected: {
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'West|2|1': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
      },
      before: [
        ['East|1|4', walkover(2)],
        ['East|1|2', walkover(1)],
        ['East|1|1', { matchUpStatus: DOUBLE_WALKOVER }],
      ],
      call: ['East|1|3', { winningSide: 1 }],
      participantsCount: 8,
      propagatesBye: true,
      drawType: COMPASS,
      drawSize: 8,
    },
  ],
];

it.each(SCENARIOS)('%s: the crossing is planned', (name, scenario) => {
  const { drawType, drawSize, participantsCount, propagatesBye } = scenario;
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: propagatesBye } },
    drawProfiles: [{ drawType, drawSize, participantsCount, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  const params = ([address, outcome]: Entry) => ({
    matchUpId: matchUpAt(address).matchUpId,
    propagateExitStatus: true,
    outcome,
    drawId,
  });
  for (const entry of scenario.before) {
    expect(tournamentEngine.setMatchUpStatus(params(entry)).success).toEqual(true);
  }
  const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const call = params(scenario.call);

  expect(compareCrossingSaved(saved, name, { prepared, params: call }).recorded).toBe(1);

  // the state itself, so that two writers wrong in the same way do not pass
  for (const [address, { matchUpStatus, carriedSides }] of Object.entries(scenario.expected)) {
    const matchUp = matchUpAt(address);
    expect(matchUp.matchUpStatus, address).toEqual(matchUpStatus);
    expect(Object.keys(matchUp.sideExitProvenance ?? {}), address).toEqual(carriedSides);
  }
});
