import { projectExitReceiptSides } from '@Query/matchUps/exitReceiptSides';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import type { DrawLink, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { buildStructuralIndex } from '@Query/matchUps/structuralIndex';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { BYE, COMPLETED, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { SideExitProvenanceEntry, Tournament } from '@Types/tournamentTypes';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

afterEach(() => engine.reset());

function seats(record: Tournament) {
  const event = defined(record.events, 'events')[0];
  const draw = defined(event.drawDefinitions, 'draws')[0];
  const matches = defined(matchUpsOf(defined(draw.structures, 'structures')[0]), 'matchUps');
  const seat = (round: number, position: number) =>
    defined(
      matches.find((match) => match.roundNumber === round && match.roundPosition === position),
      'seat',
    );
  return {
    drawId: draw.drawId,
    structureId: defined(draw.structures, 'structures')[0].structureId,
    source: seat(1, 1),
    paired: seat(1, 2),
    receiver: seat(2, 1),
    unrelated: seat(1, 4),
  };
}

it.each([
  ['positional', WALKOVER],
  ['positional', RETIRED],
  ['positional', COMPLETED],
  ['feeder', WALKOVER],
  ['feeder', RETIRED],
  ['feeder', COMPLETED],
] as const)('projects a %s receipt carrying %s on a BYE without altering the stored record', (shape, status) => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 5333,
    drawProfiles: [{ drawSize: 8 }],
  });
  const { source, paired, receiver, structureId, drawId, unrelated } = seats(tournamentRecord);
  source.winnerMatchUpId = receiver.matchUpId;
  paired.winnerMatchUpId = receiver.matchUpId;
  // Both positions are occupied. The first feeder supplied the higher position and is displayed on side two.
  source.drawPositions = [7, 8];
  paired.drawPositions = [1, 2];
  receiver.drawPositions = [1, 7];
  receiver.matchUpStatus = BYE;
  const entry: SideExitProvenanceEntry =
    status === COMPLETED
      ? { sourceMatchUpId: unrelated.matchUpId, previousMatchUpStatus: COMPLETED }
      : { sourceMatchUpId: unrelated.matchUpId, matchUpStatus: status };
  const key = shape === 'positional' ? '2' : JSON.stringify(['winner', structureId, source.matchUpId]);
  receiver.sideExitProvenance = { [key]: entry };
  engine.setState(tournamentRecord);
  const raw = structuredClone(engine.getTournament().tournamentRecord);
  const view = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find((matchUp) => matchUp.matchUpId === receiver.matchUpId);
  expect(view?.matchUpStatus).toBe(BYE);
  expect(view?.sideExitProvenance).toEqual({ 2: entry });
  const found = engine.findMatchUp({ drawId, matchUpId: receiver.matchUpId, inContext: true }).matchUp;
  expect(found?.matchUpStatus).toBe(BYE);
  expect(found?.sideExitProvenance).toEqual({ 2: entry });
  const event = defined(raw.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
  const index = buildStructuralIndex({ tournamentRecord: raw, drawDefinition, event });
  expect(index.matchUps.find((matchUp) => matchUp.matchUpId === receiver.matchUpId)?.sideExitProvenance).toEqual({
    2: entry,
  });
  expect(engine.getTournament().tournamentRecord).toEqual(raw);
});

const context = { structureId: 'Consolation', tournamentId: 't', eventId: 'e', drawId: 'd' };
const receiver: HydratedMatchUp = {
  ...context,
  matchUpId: 'round-3',
  sides: [
    { sideNumber: 1, drawPosition: 8 },
    { sideNumber: 2, drawPosition: 21 },
  ],
};
const feeder: HydratedMatchUp = {
  ...context,
  matchUpId: 'round-2/7',
  winnerMatchUpId: receiver.matchUpId,
  drawPositions: [21],
  roundPosition: 7,
};
const other: HydratedMatchUp = {
  ...context,
  matchUpId: 'round-2/8',
  winnerMatchUpId: receiver.matchUpId,
  drawPositions: [8],
  roundPosition: 8,
};
const structure: Structure = { structureId: context.structureId, matchUps: [feeder, other, receiver] };
const receipt = {
  sourceMatchUpId: 'round-1/7',
  matchUpStatus: WALKOVER,
  previousMatchUpStatus: DOUBLE_WALKOVER,
} as const;

it('one actual advancing feeder keeps its key through an empty, singly occupied, or fully occupied feed round', () => {
  const target = { ...receiver, feedRound: true, roundNumber: 3, roundPosition: 4, drawPositions: [] };
  const advancing = { ...feeder, roundNumber: 2, roundPosition: 4, drawPositions: [8, 12] };
  const structure: Structure = { structureId: context.structureId, matchUps: [advancing, target] };
  const empty = { ...target, sides: [] };
  const key = JSON.stringify(['winner', context.structureId, advancing.matchUpId]);
  const stored = { [key]: receipt };
  const vacant = { ...empty, sideExitProvenance: stored };
  projectExitReceiptSides(vacant, structure);
  expect(vacant.sideExitProvenance).toEqual({ 2: receipt });
  const single = {
    ...target,
    drawPositions: [21],
    sides: [{ sideNumber: 1, drawPosition: 21 }],
    sideExitProvenance: stored,
  };
  projectExitReceiptSides(single, structure);
  expect(single.sideExitProvenance).toEqual({ 2: receipt });
  const unsupported = {
    ...target,
    drawPositions: [21],
    sides: [{ sideNumber: 2, drawPosition: 21 }],
    sideExitProvenance: stored,
  };
  projectExitReceiptSides(unsupported, structure);
  expect(unsupported.sideExitProvenance).toBe(stored);
  const full = { ...target, drawPositions: [8, 21], sideExitProvenance: stored };
  projectExitReceiptSides(full, structure);
  expect(full.sideExitProvenance).toEqual({ 1: receipt });
  const ambiguous = {
    ...full,
    sideExitProvenance: stored,
    sides: [
      { sideNumber: 1, drawPosition: 8 },
      { sideNumber: 2, drawPosition: 12 },
    ],
    drawPositions: [8, 12],
  };
  projectExitReceiptSides(ambiguous, structure);
  expect(ambiguous.sideExitProvenance).toBe(stored);
});

it('a final reached by a unique winner link keeps the external feeder distinct from the domestic winner', () => {
  const final = {
    ...receiver,
    feedRound: true,
    roundNumber: 4,
    roundPosition: 1,
    drawPositions: [8, 21],
  };
  const domestic = { ...feeder, roundNumber: 3, roundPosition: 1 };
  const external = { ...other, structureId: 'Backdraw', roundNumber: 5, roundPosition: 1 };
  const destination: Structure = { structureId: final.structureId, matchUps: [domestic, final] };
  const source: Structure = { structureId: external.structureId, matchUps: [external] };
  const link: DrawLink = {
    linkType: 'WINNER',
    source: { structureId: source.structureId, roundNumber: 5 },
    target: { structureId: destination.structureId, roundNumber: 4, feedProfile: 'TOP_DOWN' },
  };
  const key = JSON.stringify(['winner', source.structureId, external.matchUpId]);
  const drawDefinition = { drawId: 'draw', structures: [source, destination], links: [link] };
  const keyed = { [key]: receipt };
  const target = { ...final, sideExitProvenance: keyed };
  projectExitReceiptSides(target, destination, drawDefinition);
  expect(target.sideExitProvenance).toEqual({ 1: receipt });

  const secondDonor = { ...external, matchUpId: 'second-backdraw-final' };
  const ambiguousSource = { ...source, matchUps: [external, secondDonor] };
  const unresolvedDonor = { ...final, sideExitProvenance: keyed };
  projectExitReceiptSides(unresolvedDonor, destination, {
    ...drawDefinition,
    structures: [ambiguousSource, destination],
  });
  expect(unresolvedDonor.sideExitProvenance).toEqual(keyed);

  for (const links of [[], [link, link], [{ ...link, linkCondition: 'conditional' }]]) {
    const unresolved = { ...final, sideExitProvenance: keyed };
    projectExitReceiptSides(unresolved, destination, { ...drawDefinition, links });
    expect(unresolved.sideExitProvenance).toEqual({ [key]: receipt });
  }
});

it('uses the domestic winner when a backdraw sends the other finalist back for a rematch', () => {
  const final = { ...receiver, feedRound: true, roundNumber: 4, roundPosition: 1, drawPositions: [8, 21] };
  const domestic = { ...feeder, roundNumber: 3, roundPosition: 1, drawPositions: [8, 21] };
  const external = { ...other, structureId: 'Backdraw', roundNumber: 5, drawPositions: [1, 2] };
  const source: Structure = { structureId: external.structureId, matchUps: [external] };
  const link: DrawLink = {
    linkType: 'WINNER',
    source: { structureId: source.structureId, roundNumber: 5 },
    target: { structureId: final.structureId, roundNumber: 4, feedProfile: 'TOP_DOWN' },
  };
  const stored = { [JSON.stringify(['winner', source.structureId, external.matchUpId])]: receipt };
  const project = (donor: HydratedMatchUp, target: HydratedMatchUp = final, links = [link], provenance = stored) => {
    const destination = { structureId: final.structureId, matchUps: [donor, target] };
    const view = { ...target, sideExitProvenance: provenance };
    projectExitReceiptSides(view, destination, { drawId: 'draw', structures: [source, destination], links });
    return view.sideExitProvenance;
  };
  for (const winningSide of [1, 2]) {
    const decided: HydratedMatchUp = { ...domestic, matchUpStatus: WALKOVER, winningSide };
    expect(project(decided)).toEqual({ [3 - winningSide]: receipt });
    const domesticReceipt = { [JSON.stringify(['winner', final.structureId, domestic.matchUpId])]: receipt };
    expect(project(decided, final, [link], domesticReceipt)).toEqual({ [winningSide]: receipt });
    expect(project({ ...decided, matchUpStatus: DOUBLE_WALKOVER })).toBe(stored);
    expect(project(decided, final, [])).toBe(stored);
    expect(project(decided, final, [link, link])).toBe(stored);
    expect(project({ ...decided, matchUpStatus: 'TO_BE_PLAYED' })).toBe(stored);
    expect(project({ ...decided, drawPositions: [21, 8] })).toBe(stored);
    expect(project({ ...decided, drawPositions: [8, 21, 25] })).toBe(stored);
    expect(
      project(decided, {
        ...final,
        sides: [
          { sideNumber: 1, drawPosition: 21 },
          { sideNumber: 2, drawPosition: 8 },
        ],
      }),
    ).toBe(stored);
  }
  expect(project(domestic)).toBe(stored);
});

it.each([1, 2])(
  'reads a backdraw winner receipt in a generated final rematch after side %i advances',
  (winningSide) => {
    const drawId = 'read-rematch';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: 'DOUBLE_ELIMINATION', drawSize: 8, participantsCount: 2, drawId }],
      nonRandom: 1,
      setState: true,
    });
    const all = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
    const previous = defined(
      all().find((m) => m.structureName === 'Main' && m.roundNumber === 3),
      'previous match',
    );
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: previous.matchUpId,
        propagateExitStatus: true,
        outcome: { matchUpStatus: WALKOVER, winningSide },
      }).success,
    ).toBe(true);
    const back = defined(
      all().find((m) => m.structureName === 'Backdraw' && m.roundNumber === 4),
      'backdraw final',
    );
    const record = structuredClone(engine.getTournament().tournamentRecord);
    const event = defined(record.events, 'events')[0];
    const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
    const main = defined(
      drawDefinition.structures?.find((s) => s.structureName === 'Main'),
      'main draw',
    );
    const final = defined(
      matchUpsOf(main)?.find((m) => m.roundNumber === 4),
      'final',
    );
    const entry = {
      matchUpStatus: WALKOVER,
      previousMatchUpStatus: WALKOVER,
      sourceMatchUpId: previous.matchUpId,
    } as const;
    const key = JSON.stringify(['winner', back.structureId, back.matchUpId]);
    final.sideExitProvenance = { [key]: entry };
    engine.setState(record);
    const expected = { [3 - winningSide]: entry };
    expect(all().find((m) => m.matchUpId === final.matchUpId)?.sideExitProvenance).toEqual(expected);
    expect(
      engine.findMatchUp({ drawId, matchUpId: final.matchUpId, inContext: true }).matchUp?.sideExitProvenance,
    ).toEqual(expected);
    const index = buildStructuralIndex({ tournamentRecord: record, drawDefinition, event });
    expect(index.matchUps.find((m) => m.matchUpId === final.matchUpId)?.sideExitProvenance).toEqual(expected);
    expect(engine.getTournament().tournamentRecord).toEqual(record);
    expect(final.sideExitProvenance).toEqual({ [key]: entry });
  },
);

it('a pair of winner edges cannot assign a receipt to two occupied seats from one feeder or to unrelated occupants', () => {
  const key = JSON.stringify(['winner', feeder.structureId, feeder.matchUpId]);
  const stored = { [key]: receipt };
  for (const positions of [
    [8, 21],
    [33, 34],
  ]) {
    const donors = {
      ...structure,
      matchUps: [{ ...feeder, drawPositions: [8, 21] }, { ...other, drawPositions: [10] }, receiver],
    };
    const occupied = {
      ...receiver,
      drawPositions: positions,
      sides: positions.map((drawPosition, i) => ({ sideNumber: i + 1, drawPosition })),
      sideExitProvenance: stored,
    };
    projectExitReceiptSides(occupied, donors);
    expect(occupied.sideExitProvenance).toBe(stored);
  }
});

it('the record schema admits positional and qualified keys, including escaped IDs, and rejects malformed keys', () => {
  const schema = JSON.parse(readFileSync('./src/global/schema/tournament.schema.json', 'utf8'));
  const validate = new Ajv().compile(schema.definitions.SideExitProvenance.propertyNames);
  expect(validate('1')).toBe(true);
  expect(validate('2')).toBe(true);
  for (const role of ['winner', 'loser'])
    expect(validate(JSON.stringify([role, 'structure, "red"', 'feeder\n/7']))).toBe(true);
  for (const key of [
    '0',
    '3',
    'source',
    '["other","a","b"]',
    '["winner","","b"]',
    '["loser","source"]',
    '["loser","a","line\nnot-escaped"]',
  ]) {
    expect(validate(key)).toBe(false);
  }
});

it('retains a stored positional receipt when a qualified feeder reaches that occupied key', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const positional: SideExitProvenanceEntry = { previousMatchUpStatus: COMPLETED };
  const stored = { 2: positional, [key]: receipt };
  const target = { ...receiver, sideExitProvenance: stored };
  projectExitReceiptSides(target, structure);
  expect(target.sideExitProvenance).toBe(stored);
});

it('reads the qualified loser receipt written by scoring and the older positional form on the same first-match seat', () => {
  const drawId = 'read-first-match-loser';
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: 'FIRST_MATCH_LOSER_CONSOLATION', drawSize: 8, participantsCount: 5, drawId }],
    nonRandom: 9000341,
  });
  engine.setState(tournamentRecord);
  const all = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
  const source = defined(
    all().find((m) => m.structureName === 'Main' && m.roundNumber === 2 && m.roundPosition === 2),
    'donor',
  );
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    }).success,
  ).toBe(true);
  const record = structuredClone(engine.getTournament().tournamentRecord);
  const event = defined(record.events, 'events')[0];
  const draw = defined(event.drawDefinitions, 'draws')[0];
  const member = defined(
    draw.structures?.flatMap((s) => matchUpsOf(s) ?? []).find((m) => m.matchUpId === source.loserMatchUpId),
    'receiver',
  );
  const entry = { matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER, sourceMatchUpId: source.matchUpId };
  const key = JSON.stringify(['loser', source.structureId, source.matchUpId]);
  expect(member.sideExitProvenance).toEqual({ [key]: entry });
  const read = () => all().find((m) => m.matchUpId === member.matchUpId)?.sideExitProvenance;
  expect(read()).toEqual({ 1: entry });
  member.sideExitProvenance = { 1: entry };
  engine.setState(record);
  expect(read()).toEqual({ 1: entry });
  member.sideExitProvenance = { [key]: entry };
  const link = defined(
    draw.links?.find((link) => link.linkCondition === 'FIRST_MATCHUP'),
    'conditional link',
  );
  draw.links = [...(draw.links ?? []), structuredClone(link)];
  engine.setState(record);
  expect(read()).toEqual({ [key]: entry });
});

it('projects normal winner seats with neither position occupied and when only the opposite winner is seated', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const stored = { [key]: receipt };
  for (const [sides, expectedSide] of [
    [[], 1],
    [[{ sideNumber: 1, drawPosition: 8 }], 2],
  ] as const) {
    const target = { ...receiver, sides: [...sides], sideExitProvenance: stored };
    projectExitReceiptSides(target, structure);
    expect(target.sideExitProvenance).toEqual({ [expectedSide]: receipt });
  }
});

it('keeps winner keys unresolved when feeder order or the recorded occupied position cannot be verified', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const stored = { [key]: receipt };
  const topologies: [HydratedMatchUp, HydratedMatchUp[]][] = [
    [{ ...receiver, drawPositions: [8], sides: [] }, [feeder, other]],
    [receiver, [feeder, { ...other, roundPosition: feeder.roundPosition }]],
    [{ ...receiver, feedRound: true }, [feeder, other]],
    [{ ...receiver, feedRound: true, roundNumber: 4, roundPosition: 7 }, [{ ...feeder, roundNumber: 1 }]],
  ];
  for (const [target, members] of topologies) {
    const match = { ...target, sideExitProvenance: stored };
    projectExitReceiptSides(match, { ...structure, matchUps: [...members, target] });
    expect(match.sideExitProvenance).toBe(stored);
  }
});

it('projects a vacant first-round loser seat and preserves all receipts when two sources claim that same seat', () => {
  const target: HydratedMatchUp = { ...receiver, sides: [], drawPositions: [], roundNumber: 1, roundPosition: 1 };
  const destination = { structureId: target.structureId, matchUps: [target] };
  const sources = ['East', 'West'].map((structureId) => ({
    structureId,
    matchUps: [{ matchUpId: structureId + '-first', roundNumber: 1, roundPosition: 1 }],
  }));
  const links: DrawLink[] = sources.map((source) => ({
    linkType: 'LOSER',
    source: { structureId: source.structureId, roundNumber: 1 },
    target: { structureId: destination.structureId, roundNumber: 1, feedProfile: 'BOTTOM_UP' },
  }));
  const draw = { drawId: context.drawId, structures: [...sources, destination], links };
  const keys = sources.map((source) => JSON.stringify(['loser', source.structureId, source.matchUps[0].matchUpId]));
  const otherReceipt: SideExitProvenanceEntry = { sourceMatchUpId: 'other', matchUpStatus: RETIRED };
  const first = { ...target, sideExitProvenance: { [keys[0]]: receipt } };
  projectExitReceiptSides(first, destination, draw);
  expect(first.sideExitProvenance).toEqual({ 1: receipt });

  const competing = { [keys[0]]: receipt, [keys[1]]: otherReceipt };
  const ambiguous = { ...target, sideExitProvenance: competing };
  projectExitReceiptSides(ambiguous, destination, draw);
  expect(ambiguous.sideExitProvenance).toEqual(competing);

  for (const key of [
    '["loser",',
    '["loser","East"]',
    JSON.stringify(['loser', 'unknown', 'other']),
    JSON.stringify(['loser', target.structureId, target.matchUpId]),
  ]) {
    const stored = { [key]: receipt };
    const unresolved = { ...target, sideExitProvenance: stored };
    projectExitReceiptSides(unresolved, destination, draw);
    expect(unresolved.sideExitProvenance).toBe(stored);
  }
});
