import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecords } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_WALKOVER, DOUBLE_DEFAULT, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CONTAINER, DOUBLE_ELIMINATION, PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import type { MatchUp, Tournament } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';

afterEach(() => vi.restoreAllMocks());

const drawId = 'linked-teams';
const stored = () => Object.values(getTournamentRecords())[0] as Tournament;

function setup(
  drawType: string,
  participantsCount = 4,
  format: 'DOMINANT_DUO' | 'COLLEGE_D3' | 'USTA_COLLEGE' = 'DOMINANT_DUO',
) {
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawType,
        drawSize: participantsCount <= 4 ? 4 : 8,
        participantsCount,
        eventType: TEAM,
        tieFormat: resolveTieFormat(format),
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  expect(result.success).toBe(true);
  expect(drawInvariants(stored())).toEqual([]);
  const before = structuredClone(stored());
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  expect(drawInvariants(stored(), before)).toEqual([]);
}

function at(name: string, round = 1, position = 1) {
  const s = stored().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  if (!s || s.structureType === CONTAINER) throw Error(name);
  const m = s.matchUps?.find((m) => m.roundNumber === round && m.roundPosition === position);
  if (!m) throw Error([name, round, position].join('/'));
  return m;
}

const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } } satisfies Pick<MatchUp, 'matchUpStatus' | 'score'>;
function put(match: MatchUp, outcome: Pick<MatchUp, 'matchUpStatus' | 'winningSide' | 'score'> = { winningSide: 1 }) {
  const before = structuredClone(stored());
  const result = playFixtureResult({
    drawId,
    matchUpId: match.matchUpId,
    outcome,
    propagateExitStatus: true,
    propagateRetirementAsExit: true,
  });
  expect(result.success).toBe(true);
  expect(drawInvariants(stored(), before)).toEqual([]);
}
function line(name: string, sideNumber: number) {
  return at(name).sides?.find((s) => s.sideNumber === sideNumber)?.lineUp;
}

it.each([
  ['Eliminator', 'Qualifier 2', 2],
  ['Qualifier 1', 'Final', 1],
] as const)('clearing %s releases the only team on the linked dual', (source, target, winningSide) => {
  setup(PAGE_PLAYOFF);
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  put(at(source), { winningSide });
  expect(line(target, 1)?.length).toBeGreaterThan(0);
  put(at(source), clear);
  expect(record).not.toHaveBeenCalled();
  expect(line(target, 1)).toBeUndefined();
});

it.each([
  ['Eliminator', 'Qualifier 2'],
  ['Qualifier 2', 'Final'],
])('clearing the second arrival from %s keeps the other lineup', (source, target) => {
  setup(PAGE_PLAYOFF);
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  put(at('Qualifier 1'));
  put(at('Eliminator'));
  if (source === 'Qualifier 2') put(at(source));
  const first = structuredClone(line(target, 1));
  expect(first?.length).toBeGreaterThan(0);
  expect(line(target, 2)?.length).toBeGreaterThan(0);
  put(at(source), clear);
  expect(record).not.toHaveBeenCalled();
  expect(line(target, 2)).toBeUndefined();
  expect(line(target, 1)).toStrictEqual(first);
});

it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
  'replacing a %s removes the Decider lineup on either route',
  (matchUpStatus) => {
    for (const structure of ['Main', 'Backdraw']) {
      setup(DOUBLE_ELIMINATION, 3, 'COLLEGE_D3');
      put(at('Main', 1, 2));
      if (structure === 'Backdraw') put(at('Main', 2));
      put(at(structure, 2), { matchUpStatus });
      // the remaining finalist takes the open side, as a player does in singles
      expect(line('Decider', 1)?.length).toBeGreaterThan(0);
      put(at(structure, 2));
      expect(line('Decider', 1)).toBeUndefined();
    }
  },
);

it('clearing the Main final releases both sides of the Decider', () => {
  setup(DOUBLE_ELIMINATION, 3, 'COLLEGE_D3');
  put(at('Main', 1, 2));
  put(at('Main', 2));
  put(at('Backdraw', 2));
  put(at('Main', 3));
  for (const side of [1, 2]) expect(line('Decider', side)?.length).toBeGreaterThan(0);
  put(at('Main', 3), clear);
  for (const side of [1, 2]) expect(line('Decider', side)).toBeUndefined();
});
// The walkover sends the Eliminator winner through Qualifier 2 into the Final.
// Replacing the Eliminator result takes that team back across both links.
it('releases the lineup from the onward winner link too', () => {
  setup(PAGE_PLAYOFF);
  const before = structuredClone(stored());
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId: at('Qualifier 1').matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    propagateExitStatus: true,
  });
  expect(result.success).toBe(true);
  // The walkover can create an undefined lineUp on the waiting side before the other team arrives.
  const target = at('Qualifier 2').matchUpId;
  const violations = drawInvariants(stored(), before);
  expect(
    violations.filter(
      (v) =>
        !(
          v.rule === 'undefined-key' &&
          v.matchUpId === target &&
          v.sideNumber === 2 &&
          v.detail === 'matchUp.sides[1].lineUp'
        ),
    ),
  ).toEqual([]);
  put(at('Eliminator'));
  const played = () => at('Eliminator').tieMatchUps?.filter((m) => m.winningSide);
  const wins = structuredClone(played());
  const players = structuredClone(at('Eliminator').sides);
  expect(wins?.map((m) => m.winningSide)).toEqual([1, 1]);
  expect(line('Qualifier 2', 2)?.length).toBeGreaterThan(0);
  expect(line('Final', 2)?.length).toBeGreaterThan(0);
  put(at('Eliminator'), { matchUpStatus: DOUBLE_WALKOVER });
  expect(at('Eliminator').matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(at('Eliminator').winningSide).toBeUndefined();
  expect(at('Eliminator').score?.sets).toBeUndefined();
  expect(played()).toStrictEqual(wins);
  expect(at('Eliminator').sides).toStrictEqual(players);
  expect(line('Qualifier 2', 2)).toBeUndefined();
  expect(line('Final', 2)).toBeUndefined();
  expect(drawInvariants(stored())).toEqual([]);
});
