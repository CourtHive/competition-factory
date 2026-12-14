import { preserveNoticeIdentity } from '@Global/state/noticeIdentity';
import { setSubscriptions } from '@Global/state/globalState';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { MODIFY_DRAW_DEFINITION } from '@Constants/topicConstants';
import { WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * One draw notice is delivered per draw per call, and a call can change several structures. `structureIds` lists every
 * top-level structure the call changed: the ones whose `updatedAt` moved. `structureId` names at most one of them and
 * is kept for compatibility.
 */

afterEach(() => setSubscriptions({ subscriptions: {} }));

function generate(drawType: string, drawSize = 16) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType, drawSize }], setState: true });
  return drawId;
}

const structuresOf = (drawId: string): any[] => tournamentEngine.getEvent({ drawId }).drawDefinition?.structures ?? [];
const stamps = (drawId: string) =>
  Object.fromEntries(structuresOf(drawId).map(({ structureId, updatedAt }) => [structureId, updatedAt]));

/** the draw notices one call delivers, and the structures whose stamp it moved */
function during(drawId: string, call: () => any) {
  const delivered: any[] = [];
  setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: (payloads: any[]) => delivered.push(...payloads) } });
  const before = stamps(drawId);
  const result = call();
  expect(result.success).toEqual(true);
  const after = stamps(drawId);
  setSubscriptions({ subscriptions: {} });
  const changed = Object.keys(after).filter((structureId) => after[structureId] !== before[structureId]);
  return { delivered, changed };
}

const readyMatchUp = (drawId: string, roundNumber = 1) =>
  tournamentEngine
    .allTournamentMatchUps({ matchUpFilters: { drawIds: [drawId], roundNumbers: [roundNumber] } })
    .matchUps.find(
      (matchUp: any) => !matchUp.winningSide && matchUp.sides?.filter((side: any) => side.participantId).length === 2,
    );

const played = () => mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;

it('a score lists the one structure it changed', () => {
  const drawId = generate(SINGLE_ELIMINATION);
  const matchUp = readyMatchUp(drawId);
  const { delivered, changed } = during(drawId, () =>
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome: played() }),
  );

  expect(delivered.length).toEqual(1);
  expect(delivered[0].structureIds).toEqual([matchUp.structureId]);
  expect(changed).toEqual([matchUp.structureId]);
  expect(delivered[0].structureId).toEqual(matchUp.structureId);
});

it.each([COMPASS, FIRST_MATCH_LOSER_CONSOLATION])(
  'a %s score whose loser crosses a link lists both structures',
  (drawType) => {
    const drawId = generate(drawType);
    const matchUp = readyMatchUp(drawId);
    const { delivered, changed } = during(drawId, () =>
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome: played() }),
    );

    expect(delivered.length).toEqual(1);
    expect(changed.length).toEqual(2);
    expect(changed).toContain(matchUp.structureId);
    expect([...delivered[0].structureIds].sort()).toEqual([...changed].sort());
    // the single id names one of the two, and so cannot be read as the list
    expect(delivered[0].structureIds).toContain(delivered[0].structureId);
  },
);

it('an exit carried across a link lists both structures', () => {
  const drawId = generate(COMPASS);
  const matchUp = readyMatchUp(drawId);
  const { delivered, changed } = during(drawId, () =>
    tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
      matchUpId: matchUp.matchUpId,
      propagateExitStatus: true,
      drawId,
    }),
  );

  expect(delivered.length).toEqual(1);
  expect(changed.length).toBeGreaterThan(1);
  expect([...delivered[0].structureIds].sort()).toEqual([...changed].sort());
});

it('a change only the draw notice announces lists the structures it changed', () => {
  const drawId = generate(COMPASS);
  const [first, second] = structuresOf(drawId);
  const { delivered, changed } = during(drawId, () =>
    tournamentEngine.renameStructures({
      structureDetails: [
        { structureId: first.structureId, structureName: 'One' },
        { structureId: second.structureId, structureName: 'Two' },
      ],
      drawId,
    }),
  );

  expect(delivered.length).toEqual(1);
  expect(changed.length).toBeGreaterThan(1);
  expect([...delivered[0].structureIds].sort()).toEqual([...changed].sort());
  for (const structureId of [first.structureId, second.structureId])
    expect(delivered[0].structureIds).toContain(structureId);
});

it('the lists of the notices a call coalesces are joined', () => {
  const older = { drawId: 'd', structureIds: ['a', 'b'] };
  expect(preserveNoticeIdentity({ drawId: 'd', structureIds: ['b', 'c'] }, older).structureIds).toEqual([
    'a',
    'b',
    'c',
  ]);
  expect(preserveNoticeIdentity({ drawId: 'd' }, older).structureIds).toEqual(['a', 'b']);

  // nothing to add: the payload is returned as it is
  const whole = { drawId: 'd', structureIds: ['a', 'b', 'c'] };
  expect(preserveNoticeIdentity(whole, older)).toBe(whole);
  const alone = { drawId: 'd', structureIds: ['c'] };
  expect(preserveNoticeIdentity(alone, { drawId: 'd' })).toBe(alone);
  expect(older.structureIds).toEqual(['a', 'b']);
});
