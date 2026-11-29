import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { matchUpGovernor } from 'tods-competition-factory/governors';
import { migrateFile } from './migrateSideExitReceipts.mjs';
import { migrateRecord } from './sideExitReceipts.mjs';

const readDraw = matchUpGovernor.allDrawMatchUps;
const receiptKey = '["winner","knockout","semi-a"]';

function fixture() {
  const players = [1, 2, 3, 4].map((n) => ({ participantId: 'p' + n, participantType: 'INDIVIDUAL' }));
  const semi = (id, position, drawPositions) => ({
    matchUpId: id,
    roundNumber: 1,
    roundPosition: position,
    drawPositions,
    matchUpType: 'SINGLES',
    matchUpStatus: 'COMPLETED',
    winningSide: 1,
    winnerMatchUpId: 'final',
  });
  return {
    tournamentId: 't',
    participants: players,
    events: [
      {
        eventId: 'event',
        eventType: 'SINGLES',
        drawDefinitions: [
          {
            drawId: 'draw',
            drawType: 'SINGLE_ELIMINATION',
            structures: [
              {
                structureId: 'knockout',
                stage: 'MAIN',
                structureType: 'ITEM',
                stageSequence: 1,
                positionAssignments: players.map((p, i) => ({ drawPosition: i + 1, participantId: p.participantId })),
                matchUps: [
                  semi('semi-a', 1, [1, 2]),
                  semi('semi-b', 2, [3, 4]),
                  {
                    matchUpId: 'final',
                    roundNumber: 2,
                    roundPosition: 1,
                    roundName: 'F',
                    matchUpType: 'SINGLES',
                    matchUpStatus: 'TO_BE_PLAYED',
                    drawPositions: [1, 3],
                    sideExitProvenance: { 1: { previousMatchUpStatus: 'COMPLETED', sourceMatchUpId: 'semi-a' } },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

const getStructure = (record) => record.events[0].drawDefinitions[0].structures[0];
const finalMatch = (record) => getStructure(record).matchUps[2];

test('a directly corroborated winner arrival moves once and every public match reads identically', () => {
  const record = fixture();
  const input = structuredClone(record);
  const first = migrateRecord(record, readDraw);
  assert.equal(first.counts.moved, 1);
  assert.deepEqual(first.counts.unresolved, {});
  assert.deepEqual(record, input);
  assert.deepEqual(finalMatch(first.record).sideExitProvenance, {
    [receiptKey]: finalMatch(record).sideExitProvenance[1],
  });
  const second = migrateRecord(first.record, readDraw);
  assert.equal(second.counts.moved, 0);
  assert.equal(second.counts.qualified, 1);
  assert.deepEqual(second.record, first.record);
  assert.deepEqual(second.counts.unresolved, first.counts.unresolved);
});

for (const [name, alter] of Object.entries({
  'missing historical origin': (r) => {
    delete finalMatch(r).sideExitProvenance[1].sourceMatchUpId;
  },
  'unproven relay': (r) => {
    finalMatch(r).sideExitProvenance[1].sourceMatchUpId = 'past-round';
  },
  'contradictory occupying position': (r) => {
    finalMatch(r).drawPositions = [2, 3];
  },
  'wrong receiving side': (r) => {
    const m = finalMatch(r);
    m.sideExitProvenance = { 2: m.sideExitProvenance[1] };
  },
  'changed outgoing edge': (r) => {
    getStructure(r).matchUps[0].winnerMatchUpId = 'different-target';
  },
  'duplicate match identity': (r) => {
    getStructure(r).matchUps.push(structuredClone(getStructure(r).matchUps[0]));
  },
  'conflicting seat assignment': (r) => {
    getStructure(r).positionAssignments.push({ drawPosition: 1, participantId: 'other' });
  },
  'source with a different status': (r) => {
    getStructure(r).matchUps[0].matchUpStatus = 'WALKOVER';
  },
  'unchanged historical carry': (r) => {
    finalMatch(r).sideExitProvenance[1].matchUpStatus = 'BYE';
  },
  'key already occupied': (r) => {
    finalMatch(r).sideExitProvenance[receiptKey] = { previousMatchUpStatus: 'BYE' };
  },
  'nested TEAM tie line': (r) => {
    const m = finalMatch(r);
    m.tieMatchUps = [{ matchUpId: 'line', sideExitProvenance: m.sideExitProvenance }];
    delete m.sideExitProvenance;
  },
})) {
  test(name + ' leaves every source field intact', () => {
    const input = fixture();
    alter(input);
    const result = migrateRecord(input, readDraw);
    assert.equal(result.counts.moved, 0);
    assert.equal(
      Object.values(result.counts.unresolved).reduce((a, b) => a + b, 0),
      1,
    );
    assert.deepEqual(input, result.record);
  });
}

test('legacy-only, qualified and malformed receipts stay separate', () => {
  const input = fixture();
  const match = finalMatch(input);
  match.sideExitProvenance = { [receiptKey]: { previousMatchUpStatus: 'BYE' }, odd: {} };
  match.matchUpStatusCodes = [{ sideNumber: 1, previousMatchUpStatus: 'RETIRED' }];
  const result = migrateRecord(input, () => {
    throw new Error('No draw query needed');
  });
  assert.equal(result.counts.legacyEntries, 1);
  assert.equal(result.counts.legacyWithoutOrigin, 1);
  assert.equal(result.counts.qualified, 1);
  assert.equal(result.counts.malformedKeys, 1);
  assert.equal(result.counts.malformedKeysWithoutOrigin, 1);
  assert.equal(result.counts.qualifiedWithoutOrigin, 1);
  assert.deepEqual(input, result.record);
});

test('a reader that cannot project the proposed key rejects the entire draw', () => {
  const input = fixture();
  const result = migrateRecord(input, (args) => {
    const match = args.drawDefinition.structures[0].matchUps[2];
    const viewed = readDraw(args);
    if (Object.hasOwn(match.sideExitProvenance, receiptKey)) {
      viewed.matchUps.find((m) => m.matchUpId === 'final').sideExitProvenance = match.sideExitProvenance;
    }
    return viewed;
  });
  assert.deepEqual(result.counts.unresolved, { projectionMismatch: 1 });
  assert.deepEqual(input, result.record);
});

test('dry run produces only counts and output mode never replaces an existing file', async (t) => {
  const { rm } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'side-exit-migration-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'input.jsonl');
  const output = join(dir, 'new.jsonl');
  const line = JSON.stringify({ id: 't', source: 'fixture', data: fixture() }) + '\n';
  await writeFile(file, line);
  const dry = await migrateFile(file, undefined, readDraw);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.changedRecords, 1);
  assert.equal(dry.idempotenceCheckedRecords, 1);
  assert.deepEqual(await readdir(dir), ['input.jsonl']);
  const committed = await migrateFile(file, output, readDraw);
  assert.equal(committed.inputSha256, dry.inputSha256);
  assert.equal((await stat(output)).mode & 0o777, 0o600);
  const emitted = await readFile(output, 'utf8');
  assert.equal(JSON.parse(emitted).source, 'fixture');
  const repeat = await migrateFile(output, undefined, readDraw);
  assert.equal(repeat.changedRecords, 0);
  assert.deepEqual(repeat.receipts.unresolved, dry.receipts.unresolved);
  await assert.rejects(migrateFile(file, output, readDraw));
  assert.equal(await readFile(output, 'utf8'), emitted);
  assert.equal(await readFile(file, 'utf8'), line);
  const ambiguous = line.replace('"source":"fixture"', '"source":"one","source":"two","n":9007199254740993');
  await writeFile(file, ambiguous);
  const untouched = join(dir, 'preserved.jsonl');
  const abstained = await migrateFile(file, untouched, readDraw);
  assert.equal(abstained.changedRecords, 0);
  assert.equal(abstained.receipts.unresolved.sourceRoundTripChanged, 1);
  assert.equal(await readFile(untouched, 'utf8'), ambiguous);
  await writeFile(file, line + 'invalid JSON\n');
  await assert.rejects(migrateFile(file, join(dir, 'partial'), readDraw));
  assert.deepEqual((await readdir(dir)).sort(), ['input.jsonl', 'new.jsonl', 'preserved.jsonl']);
});

function linkedFixture(status) {
  const record = fixture();
  const draw = record.events[0].drawDefinitions[0];
  const [a, b, final] = getStructure(record).matchUps;
  delete final.sideExitProvenance;
  a.matchUpStatus = status;
  a.loserMatchUpId = b.loserMatchUpId = 'consolation-final';
  draw.links = [
    {
      linkType: 'LOSER',
      source: { structureId: 'knockout', roundNumber: 1 },
      target: { structureId: 'consolation', roundNumber: 1, feedProfile: 'TOP_DOWN' },
    },
  ];
  draw.structures.push({
    structureId: 'consolation',
    stage: 'CONSOLATION',
    stageSequence: 1,
    structureType: 'ITEM',
    positionAssignments: [
      { drawPosition: 1, participantId: 'p2' },
      { drawPosition: 2, participantId: 'p4' },
    ],
    matchUps: [
      {
        matchUpId: 'consolation-final',
        roundNumber: 1,
        roundPosition: 1,
        matchUpType: 'SINGLES',
        matchUpStatus: 'TO_BE_PLAYED',
        drawPositions: [1, 2],
        sideExitProvenance: {
          1: { sourceMatchUpId: 'semi-a', previousMatchUpStatus: status, matchUpStatus: status },
        },
      },
    ],
  });
  return record;
}

for (const status of ['WALKOVER', 'RETIRED', 'DEFAULTED']) {
  test('the winner of a ' + status + ' preserves the original arrival payload', () => {
    const record = fixture();
    getStructure(record).matchUps[0].matchUpStatus = status;
    finalMatch(record).sideExitProvenance[1].previousMatchUpStatus = status;
    const original = JSON.stringify(finalMatch(record).sideExitProvenance[1]);
    const { record: proposed, counts } = migrateRecord(record, readDraw);
    assert.equal(counts.moved, 1);
    assert.equal(JSON.stringify(finalMatch(proposed).sideExitProvenance[receiptKey]), original);
  });
  test('a witnessed ' + status + ' loser carries its unchanged payload to the fixed linked seat', () => {
    const record = linkedFixture(status);
    const linked = (r) => r.events[0].drawDefinitions[0].structures[1].matchUps[0];
    const key = '["loser","knockout","semi-a"]';
    const original = JSON.stringify(linked(record).sideExitProvenance[1]);
    const { record: proposed, counts } = migrateRecord(record, readDraw);
    assert.equal(counts.moved, 1);
    assert.equal(JSON.stringify(linked(proposed).sideExitProvenance[key]), original);
    const second = migrateRecord(proposed, readDraw);
    assert.equal(second.counts.moved, 0);
    assert.deepEqual(second.record, proposed);
  });
}

for (const [name, alter] of Object.entries({
  'a second incoming source carrying the same participant': (d) => {
    d.structures[0].matchUps[1].drawPositions = [2, 4];
  },
  'conditional loser feed': (d) => {
    d.links[0].linkCondition = 'conditional';
  },
  'random loser feed': (d) => {
    d.links[0].target.feedProfile = 'RANDOM';
  },
  'multiple possible loser links': (d) => {
    d.links.push(structuredClone(d.links[0]));
  },
  'changed receiving structure': (d) => {
    d.links[0].target.structureId = 'elsewhere';
  },
  'same integer position with unrelated occupant': (d) => {
    d.structures[1].positionAssignments[0].participantId = 'p1';
  },
  'vacant linked receiving seat': (d) => {
    delete d.structures[1].positionAssignments[0].participantId;
  },
  'correct exit status without a historical source': (d) => {
    delete d.structures[1].matchUps[0].sideExitProvenance[1].sourceMatchUpId;
  },
})) {
  test(name + ' remains unresolved', () => {
    const record = linkedFixture('WALKOVER');
    alter(record.events[0].drawDefinitions[0]);
    const result = migrateRecord(record, readDraw);
    assert.equal(result.counts.moved, 0);
    assert.equal(
      Object.values(result.counts.unresolved).reduce((a, b) => a + b, 0),
      1,
    );
    assert.deepEqual(result.record, record);
  });
}
