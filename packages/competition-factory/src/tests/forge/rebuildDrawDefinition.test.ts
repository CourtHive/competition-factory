import { requireItemStructure } from '@Tests/helpers/structureKind';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getDrawCompleteness } from '@Query/drawDefinition/getDrawCompleteness';
import {
  sideOnlyRebuildInput,
  stripDrawRebuildEvidence,
} from '../../../scripts/migrations/stripDrawRebuildEvidence.mjs';
import { drawsGovernor } from '@Assemblies/governors';
import { rebuildDrawDefinition } from '../../forge/rebuildDrawDefinition';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

import { ASSIGN_OFFICIAL } from '@Constants/timeItemConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';

function snapshot(drawSize: number, seed: number, drawType = 'SINGLE_ELIMINATION'): DrawDefinition {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize }],
    nonRandom: seed,
    completeAllMatchUps: true,
  });
  return tournamentRecord.events![0].drawDefinitions![0];
}

it.each(['SINGLE_ELIMINATION', 'FIRST_ROUND_LOSER_CONSOLATION', 'COMPASS', 'ROUND_ROBIN'])(
  'replays completed %s snapshots',
  (drawType) => {
    const draw = snapshot(8, 10, drawType);
    const result = rebuildDrawDefinition(stripDrawRebuildEvidence(draw));
    expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
    if (result.status === 'candidate') {
      expect(result.directives.length).toBeGreaterThan(0);
      expect(result.drawDefinition).toEqual(stripDrawRebuildEvidence(draw, { provenance: false }));
    }
  },
);

it('preserves annotations and live scores with reversed, tied and missing timestamps, without changing the live engine', () => {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], nonRandom: 14 });
  tournamentEngine.setState(tournamentRecord);
  const firstRound = tournamentEngine.allDrawMatchUps({ drawId }).matchUps.filter((m) => m.roundNumber === 1);
  for (const m of firstRound.slice(0, 2)) {
    expect(
      tournamentEngine.setMatchUpStatus({
        drawId,
        matchUpId: m.matchUpId,
        outcome: { matchUpStatus: 'COMPLETED', winningSide: 1 },
      }).success,
    ).toBe(true);
  }
  const semi = tournamentEngine
    .allDrawMatchUps({ drawId })
    .matchUps.find((m) => m.roundNumber === 2 && m.drawPositions.filter(Boolean).length === 2);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: semi.matchUpId,
      outcome: { matchUpStatus: 'IN_PROGRESS', score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] } },
    }).success,
  ).toBe(true);
  const before = tournamentEngine.getTournament().tournamentRecord;
  const draw = structuredClone(before.events[0].drawDefinitions[0]);
  for (const m of draw.structures[0].matchUps) {
    m.notes = 'original note ' + m.matchUpId;
    m.schedule = { ...m.schedule, official: 'official-id', scheduledTime: '14:15' };
    m.extensions = [{ name: 'vendor', value: { reviewers: ['one'] } }];
    m.timeItems = [{ itemType: ASSIGN_OFFICIAL, itemValue: 'official-id' }];
    if (m.roundNumber === 1) m.schedule.scoredTime = '2026-01-02T10:00:00Z';
    else delete m.schedule.scoredTime;
    if (m.matchUpId === semi.matchUpId) m.schedule.scoredTime = '2026-01-01T10:00:00Z';
  }
  draw.notes = 'TD notes';
  draw.structures[0].notes = 'Structure notes';
  draw.structures[0].positionAssignments[0].notes = 'Desk check-in';
  draw.structures[0].matchUps[0].unknownProviderAttribute = { officials: [{ role: 'Chair', providerId: 'c1' }] };
  const input = structuredClone(draw);
  const result = rebuildDrawDefinition(draw);
  expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
  if (result.status === 'candidate') {
    expect(result.drawDefinition).toEqual(input);
    expect(result.directives.at(-1)?.params.matchUpId).toBe(semi.matchUpId);
    expect(matchUpsOf(result.drawDefinition.structures?.[0])?.[0].extensions).not.toBe(
      draw.structures[0].matchUps[0].extensions,
    );
  }
  expect(draw).toEqual(input);
  expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
});

it('reports duplicate identities and impossible feeder positions without returning a partial draw', () => {
  const draw = snapshot(4, 33);
  const ms = matchUpsOf(draw.structures![0])!;
  const final = ms.find((m) => m.roundNumber === 2)!;
  final.drawPositions = [99, 100];
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved' });
  ms[0].matchUpId = ms[1].matchUpId;
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason: 'invalid-match-ids' });
});

it('reconstructs a masked consolation walkover and unwinds it on correction', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: 'FEED_IN_CHAMPIONSHIP', drawSize: 8 }],
    nonRandom: 1,
    setState: true,
  });
  const source = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === 3);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 },
    }).success,
  ).toBe(true);
  const { tournamentRecord } = tournamentEngine.getTournament();
  const known = tournamentRecord.events[0].drawDefinitions[0];
  const stored = stripDrawRebuildEvidence(known);
  const reference = stripDrawRebuildEvidence(known, { provenance: false });
  expect(stored).not.toEqual(reference);
  const result = rebuildDrawDefinition(stored);
  expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
  if (result.status !== 'candidate') return;
  expect(result.drawDefinition).toEqual(reference);
  expect(rebuildDrawDefinition(result.drawDefinition)).toEqual(result);
  const contradictory = structuredClone(known);
  const tagged = contradictory.structures.flatMap((s) => s.matchUps).find((m) => m.sideExitProvenance);
  Object.values(tagged.sideExitProvenance as Record<string, { sourceMatchUpId: string }>)[0].sourceMatchUpId =
    'other-match';
  expect(rebuildDrawDefinition(contradictory)).toMatchObject({ status: 'unresolved' });
  expect(result.directives.map((d) => d.params.matchUpId)).toEqual([source.matchUpId]);

  tournamentEngine.setState(structuredClone(tournamentRecord));
  expect(tournamentEngine.resetDrawDefinition({ drawId }).success).toBe(true);
  expect(tournamentEngine.executionQueue(result.directives, true).success).toBe(true);
  const replayed = tournamentEngine.getTournament().tournamentRecord.events[0].drawDefinitions[0];
  const receipts = (draw: DrawDefinition) =>
    draw.structures!.flatMap((s) => (matchUpsOf(s) ?? []).map((m) => [m.matchUpId, m.sideExitProvenance]));
  expect(receipts(replayed)).toEqual(receipts(known));

  const afterCorrection = (draw: DrawDefinition) => {
    const record = structuredClone(tournamentRecord);
    record.events[0].drawDefinitions[0] = draw;
    tournamentEngine.setState(record);
    expect(
      tournamentEngine.setMatchUpStatus({
        drawId,
        matchUpId: source.matchUpId,
        outcome: { matchUpStatus: 'TO_BE_PLAYED' },
      }).success,
    ).toBe(true);
    return tournamentEngine
      .allDrawMatchUps({ drawId })
      .matchUps.map((m) => [m.matchUpId, m.drawPositions, m.matchUpStatus, m.winningSide, m.sideExitProvenance]);
  };
  expect(afterCorrection(result.drawDefinition)).toEqual(afterCorrection(known));
});

it('re-earns the three propagated compass BYEs by replaying a single double walkover', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: 'COMPASS', drawSize: 8 }],
    nonRandom: 1,
    setState: true,
  });
  const source = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === 1);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: 'DOUBLE_WALKOVER' },
    }).success,
  ).toBe(true);
  const draw = tournamentEngine.getTournament().tournamentRecord.events[0].drawDefinitions[0];
  const blinded = stripDrawRebuildEvidence(draw);
  expect(rebuildDrawDefinition(blinded)).toMatchObject({ status: 'unresolved', reason: 'unattributed-downstream-bye' });
  const stored: DrawDefinition = structuredClone(draw);
  expect(
    stored.structures!.flatMap((s) => positionAssignmentsOf(s) ?? []).filter((a) => a.byeFromPropagation),
  ).toHaveLength(3);
  for (const s of stored.structures!) for (const m of matchUpsOf(s) ?? []) delete m.sideExitProvenance;
  const result = rebuildDrawDefinition(stored);
  expect(result.status).toBe('candidate');
  if (result.status === 'candidate') {
    expect(result.directives.map((d) => d.params.matchUpId)).toEqual([source.matchUpId]);
    expect(result.drawDefinition).toEqual(draw);
  }
});

function sideOnlyDraw(): DrawDefinition {
  // Match storage order deliberately disagrees with bracket order. Only side numbers and winner identities
  // establish which semifinal fed which side of the final.
  const sides = (a: string, b: string) => [
    { sideNumber: 2, participantId: b },
    { sideNumber: 1, participantId: a, notes: 'desk note' },
  ];
  return {
    drawId: 'side-import',
    drawType: 'SINGLE_ELIMINATION',
    structures: [
      {
        structureId: 'main',
        matchUps: [
          { matchUpId: 'right', roundNumber: 1, matchUpStatus: 'COMPLETED', winningSide: 2, sides: sides('c', 'd') },
          {
            matchUpId: 'final',
            roundNumber: 2,
            matchUpStatus: 'IN_PROGRESS',
            sides: sides('a', 'd'),
            schedule: { official: 'ref' },
          },
          {
            matchUpId: 'left',
            roundNumber: 1,
            matchUpStatus: 'COMPLETED',
            winningSide: 1,
            sides: sides('a', 'b'),
            notes: 'court change',
          },
        ],
      },
    ],
  };
}

it('infers an in-flight knockout from sides and verifies the result with the public integrity queries', () => {
  const input = sideOnlyDraw();
  const before = structuredClone(input);
  const result = rebuildDrawDefinition(input);
  expect(result).toMatchObject({ status: 'candidate', normalizedStructureId: 'main' });
  if (result.status !== 'candidate') return;
  const structure = result.drawDefinition.structures![0];
  expect(positionAssignmentsOf(structure)?.map((a) => a.participantId)).toEqual(['a', 'b', 'c', 'd']);
  const [right, final, left] = matchUpsOf(structure)!;
  expect(right).toMatchObject({ roundPosition: 2, winnerMatchUpId: 'final', drawPositions: [3, 4] });
  expect(left).toMatchObject({ roundPosition: 1, winnerMatchUpId: 'final', notes: 'court change' });
  expect(final).toMatchObject({
    drawPositions: [1, 4],
    sides: matchUpsOf(input.structures![0])![1].sides,
    schedule: { official: 'ref' },
  });
  expect(input).toEqual(before);
  expect(drawsGovernor.getDrawInconsistencies({ drawDefinition: result.drawDefinition })).toMatchObject({
    valid: true,
  });
  expect(getDrawCompleteness({ drawDefinition: result.drawDefinition })).toMatchObject({
    complete: false,
  });
  const repeated = rebuildDrawDefinition(result.drawDefinition);
  expect(repeated).toMatchObject({ status: 'candidate', drawDefinition: result.drawDefinition });
});

it('compares recorded positions with the inferred sequence in its original order', () => {
  const draw = sideOnlyDraw();
  const final = matchUpsOf(draw.structures![0])![1];
  final.drawPositions = [1, 4];
  expect(rebuildDrawDefinition(draw).status).toBe('candidate');
  for (const positions of [[4, 1], [1], [1, 3]]) {
    final.drawPositions = positions;
    expect(rebuildDrawDefinition(draw)).toMatchObject({
      status: 'unresolved',
      reason: 'conflicting-import-positions',
      matchUpId: final.matchUpId,
    });
  }
});

it.each([
  { reason: 'unresolved-import-round', id: 'right', fields: { roundNumber: 0 } },
  { reason: 'ambiguous-import-side', id: 'right', fields: { sides: [{ sideNumber: 1 }, { sideNumber: 1 }] } },
  { reason: 'invalid-import-winner', id: 'right', fields: { winningSide: 2, sides: [{ sideNumber: 1 }] } },
  { reason: 'unresolved-import-bye', id: 'right', fields: { matchUpStatus: 'BYE' } },
  { reason: 'conflicting-final-slot', id: 'final', fields: { roundPosition: 2 } },
  {
    reason: 'duplicate-import-side',
    id: 'final',
    fields: {
      sides: [
        { sideNumber: 1, participantId: 'a' },
        { sideNumber: 2, participantId: 'a' },
      ],
    },
  },
  { reason: 'conflicting-feeder-side', id: 'right', fields: { winnerMatchUpId: 'left' } },
  { reason: 'missing-feeder-target', id: 'right', fields: { winnerMatchUpId: 'missing-final' } },
  { reason: 'unsupported-team-match', id: 'right', fields: { matchUpType: 'TEAM' } },
])('identifies the offending match for $reason and preserves the imported snapshot', ({ reason, id, fields }) => {
  const draw = sideOnlyDraw();
  const match = matchUpsOf(draw.structures![0])!.find((m) => m.matchUpId === id)!;
  Object.assign(match, fields);
  const before = structuredClone(draw);
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason, matchUpId: id });
  expect(draw).toEqual(before);
});

it('refuses an incomplete bracket and duplicate assigned seats without filling in the import', () => {
  const draw = sideOnlyDraw();
  const structure = draw.structures![0];
  requireItemStructure(structure).matchUps = matchUpsOf(structure)!.filter((m) => m.matchUpId !== 'final');
  const incomplete = structuredClone(draw);
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason: 'incomplete-import-bracket' });
  expect(draw).toEqual(incomplete);
  requireItemStructure(structure).positionAssignments = [
    { drawPosition: 1, participantId: 'a' },
    { drawPosition: 1, participantId: 'b' },
  ];
  const duplicate = structuredClone(draw);
  expect(rebuildDrawDefinition(draw)).toMatchObject({
    status: 'unresolved',
    reason: 'ambiguous-position-assignments',
    matchUpId: 'right',
  });
  expect(draw).toEqual(duplicate);
});

it('returns unresolved for a contradicted slot, missing feeder evidence, or repeated opening entrant', () => {
  const draw = sideOnlyDraw();
  const [right, final, left] = matchUpsOf(draw.structures![0])!;
  right.roundPosition = 1;
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason: 'conflicting-feeder-slot' });
  delete right.roundPosition;
  const old = final.sides;
  final.sides = [];
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason: 'unresolved-feeder-slot' });
  final.sides = old;
  left.sides![0].participantId = 'c';
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', reason: 'unresolved-opening-side' });
});

it('reconstructs a numbered pending feeder and a structural first-round BYE', () => {
  const draw = sideOnlyDraw();
  const [right, final, left] = matchUpsOf(draw.structures![0])!;
  right.roundPosition = 2;
  right.matchUpStatus = 'TO_BE_PLAYED';
  delete right.winningSide;
  final.matchUpStatus = 'TO_BE_PLAYED';
  final.sides = [...(final.sides?.filter((s) => s.sideNumber === 1) ?? []), {}];
  left.sides = left.sides?.filter((s) => s.sideNumber === 1);
  left.matchUpStatus = 'BYE';
  delete left.winningSide;
  const result = rebuildDrawDefinition(draw);
  expect(result).toMatchObject({ status: 'candidate' });
  if (result.status === 'candidate') {
    expect(positionAssignmentsOf(result.drawDefinition.structures?.[0])?.[1]).toEqual({ drawPosition: 2, bye: true });
    expect(result.directives).toEqual([]);
  }
});

it('recovers a pending feeder from its side position and rejects the opposite seat in the same match', () => {
  const draw = sideOnlyDraw();
  const [right, final] = matchUpsOf(draw.structures![0])!;
  right.matchUpStatus = 'TO_BE_PLAYED';
  delete right.winningSide;
  final.matchUpStatus = 'TO_BE_PLAYED';
  final.sides = final.sides?.filter((side) => side.sideNumber === 1);
  const side = right.sides!.find((held) => held.sideNumber === 1)!;
  Object.assign(side, { drawPosition: 3 });
  const before = structuredClone(draw);
  const rebuilt = rebuildDrawDefinition(draw);
  expect(rebuilt.status).toBe('candidate');
  if (rebuilt.status === 'candidate') {
    expect(matchUpsOf(rebuilt.drawDefinition.structures![0])![0]).toMatchObject({
      matchUpId: right.matchUpId,
      roundPosition: 2,
      drawPositions: [3, 4],
    });
  }
  expect(draw).toEqual(before);

  Object.assign(side, { drawPosition: 4 });
  expect(rebuildDrawDefinition(draw)).toMatchObject({
    status: 'unresolved',
    reason: 'conflicting-import-positions',
    matchUpId: right.matchUpId,
  });
});

it('exposes an unverified scoring format only when the caller requests import replay', () => {
  const draw = sideOnlyDraw();
  const left = matchUpsOf(draw.structures![0])![2];
  left.score = {
    sets: [{ setNumber: 1, side1Score: 6, side2Score: 2, winningSide: 1 }],
    scoreStringSide1: '6',
    scoreStringSide2: '2',
  };
  expect(rebuildDrawDefinition(draw)).toMatchObject({ status: 'unresolved', detail: 'ERR_MISSING_MATCHUP_FORMAT' });
  const result = rebuildDrawDefinition(draw, { allowUnverifiedScoreFormat: true });
  expect(result).toMatchObject({ status: 'candidate' });
  if (result.status === 'candidate') {
    expect(result.directives.filter((d) => d.params.disableScoreValidation).map((d) => d.params.matchUpId)).toEqual([
      'left',
    ]);
    expect(matchUpsOf(result.drawDefinition.structures![0])![2].score).toEqual(left.score);
  }
});

const linkedFormats = [
  'COMPASS',
  'FIRST_MATCH_LOSER_CONSOLATION',
  'MODIFIED_FEED_IN_CHAMPIONSHIP',
  'FEED_IN_CHAMPIONSHIP',
  'FEED_IN_CHAMPIONSHIP_TO_SF',
  'FEED_IN_CHAMPIONSHIP_TO_QF',
  'FEED_IN_CHAMPIONSHIP_TO_R16',
];

function linkedControl(drawType: string, complete: boolean) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 16, participantsCount: 14 }],
    nonRandom: 11,
    completeAllMatchUps: complete,
    setState: true,
  });
  const views = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  if (!complete) {
    // Include main R2 losers (some entered through a BYE) and a played receiving match.
    for (const m of views().filter((m) => m.stage === 'MAIN' && m.roundNumber! <= 2)) {
      if (m.matchUpStatus === 'BYE') continue;
      expect(
        tournamentEngine.setMatchUpStatus({
          drawId,
          matchUpId: m.matchUpId,
          outcome: { winningSide: 2, matchUpStatus: 'COMPLETED' },
        }).success,
      ).toBe(true);
    }
    const receiving = views().find(
      (m) =>
        m.stage !== 'MAIN' &&
        m.sides?.filter((s) => s.participantId).length === 2 &&
        m.matchUpStatus === 'TO_BE_PLAYED',
    );
    expect(receiving).toBeDefined();
    expect(
      tournamentEngine.setMatchUpStatus({
        drawId,
        matchUpId: receiving!.matchUpId,
        outcome: { winningSide: 1, matchUpStatus: 'COMPLETED' },
      }).success,
    ).toBe(true);
  }
  const reference: DrawDefinition = tournamentEngine.getTournament().tournamentRecord.events[0].drawDefinitions[0];
  return { reference, input: sideOnlyRebuildInput(reference, views()) as DrawDefinition };
}

it.each(linkedFormats)('recovers every winner and loser target in positioned and side-only %s snapshots', (format) => {
  for (const complete of [false, true]) {
    const { reference, input } = linkedControl(format, complete);
    const positioned = stripDrawRebuildEvidence(reference);
    const masked = rebuildDrawDefinition(positioned);
    expect(masked.status, JSON.stringify(masked.status === 'unresolved' && masked)).toBe('candidate');
    if (masked.status === 'candidate')
      expect(masked.drawDefinition).toEqual(stripDrawRebuildEvidence(reference, { provenance: false }));
    input.structures!.reverse();
    for (const s of input.structures!) matchUpsOf(s)!.reverse();
    const annotated = matchUpsOf(input.structures![0])![0];
    annotated.notes = 'Confirm official at desk';
    annotated.schedule = { official: 'chair-id' };
    const before = structuredClone(input);
    const result = rebuildDrawDefinition(input);
    expect(result.status, JSON.stringify(result.status === 'unresolved' && result)).toBe('candidate');
    if (result.status !== 'candidate') continue;
    expect(result.normalizedStructureIds).toEqual(input.structures!.map((s) => s.structureId));
    expect(input).toEqual(before);
    for (const s of result.drawDefinition.structures!) {
      const original = reference.structures!.find((other) => s.structureId === other.structureId)!;
      expect(positionAssignmentsOf(s)).toEqual(positionAssignmentsOf(original));
      for (const m of matchUpsOf(s)!) {
        const ref = matchUpsOf(original)!.find((other) => other.matchUpId === m.matchUpId)!;
        expect([m.drawPositions, m.winnerMatchUpId, m.loserMatchUpId, m.sideExitProvenance]).toEqual([
          ref.drawPositions,
          ref.winnerMatchUpId,
          ref.loserMatchUpId,
          ref.sideExitProvenance,
        ]);
        if (m.matchUpId === annotated.matchUpId) expect(m).toMatchObject(annotated);
      }
    }
  }
});

it('refuses incomplete links, a contradictory loser target and an incorrect receiving side', () => {
  const { input } = linkedControl('MODIFIED_FEED_IN_CHAMPIONSHIP', false);
  const truncated = structuredClone(input);
  truncated.links!.pop();
  expect(rebuildDrawDefinition(truncated)).toMatchObject({ status: 'unresolved', reason: 'incomplete-import-links' });

  const source = matchUpsOf(input.structures![0])![0];
  source.loserMatchUpId = source.matchUpId;
  expect(rebuildDrawDefinition(input)).toMatchObject({ status: 'unresolved', reason: 'conflicting-feeder-slot' });
  delete source.loserMatchUpId;
  const receiver = matchUpsOf(input.structures![1])!.find((m) => m.sides?.some((s) => s.participantId))!;
  receiver.sides!.find((s) => s.participantId)!.participantId = 'another-entrant';
  expect(rebuildDrawDefinition(input)).toMatchObject({ status: 'unresolved' });
});

it('uses positioned main-draw evidence when only the receiving structure needs reconstruction', () => {
  const { reference, input } = linkedControl('FIRST_MATCH_LOSER_CONSOLATION', false);
  const source = stripDrawRebuildEvidence(reference).structures![0];
  positionAssignmentsOf(source)![0].notes = 'Desk check-in';
  const wrongCondition = structuredClone(input);
  delete wrongCondition.links!.find((link) => link.source.roundNumber === 2)!.linkCondition;
  expect(rebuildDrawDefinition(wrongCondition)).toMatchObject({
    status: 'unresolved',
    reason: 'incomplete-import-links',
  });

  input.structures![0] = source;
  const result = rebuildDrawDefinition(input);
  expect(result).toMatchObject({ status: 'candidate', normalizedStructureIds: [input.structures![1].structureId] });
  if (result.status === 'candidate') {
    expect(result.drawDefinition.structures![0]).toMatchObject(source);
    expect(positionAssignmentsOf(result.drawDefinition.structures![1])).toEqual(
      positionAssignmentsOf(reference.structures![1]),
    );
  }
});
