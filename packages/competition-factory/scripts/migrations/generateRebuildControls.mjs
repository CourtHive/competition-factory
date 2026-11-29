// The reference is the actual current writer output before any test-only evidence is removed.
import { stripDrawRebuildEvidence } from './stripDrawRebuildEvidence.mjs';
import { createRequire } from 'node:module';
import { once } from 'node:events';

const [count = '16'] = process.argv.slice(2);
const seedCount = Number(count);
if (process.argv.length > 3 || !Number.isSafeInteger(seedCount) || seedCount < 1) {
  throw new Error('Usage: node generateRebuildControls.mjs [seeds] > draws.jsonl');
}
const require = createRequire(import.meta.url);
const { tournamentEngine, mocksEngine } = require('../../dist/index.js');
const drawTypes = [
  'SINGLE_ELIMINATION',
  'FIRST_ROUND_LOSER_CONSOLATION',
  'FEED_IN_CHAMPIONSHIP',
  'COMPASS',
  'DOUBLE_ELIMINATION',
  'ROUND_ROBIN',
];
const firstResults = ['COMPLETED', 'WALKOVER', 'DEFAULTED', 'RETIRED', 'DOUBLE_WALKOVER', 'DOUBLE_DEFAULT'];
const getDraw = (engine) => engine.getTournament().tournamentRecord.events[0].drawDefinitions[0];

async function emit(row) {
  if (!process.stdout.write(JSON.stringify(row) + '\n')) await once(process.stdout, 'drain');
}

function sideOnlyInput(reference, drawId) {
  const input = stripDrawRebuildEvidence(reference);
  const views = new Map(
    tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps.map((m) => [m.matchUpId, m]),
  );
  const structure = input.structures[0];
  delete structure.positionAssignments;
  for (const m of structure.matchUps) {
    const view = views.get(m.matchUpId);
    m.sides = view.sides.map(({ sideNumber, participantId }) => ({ sideNumber, participantId }));
    delete m.drawPositions;
    delete m.winnerMatchUpId;
  }
  return input;
}

for (let seed = 1; seed <= seedCount; seed++) {
  for (const drawType of drawTypes) {
    const drawSize = seed % 4 ? 8 : 16;
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize, participantsCount: seed % 3 ? drawSize : drawSize - 2, drawType }],
      nonRandom: seed,
    });
    tournamentEngine.setState(tournamentRecord);
    for (let step = 0; step <= seed % 8; step++) {
      const ready = tournamentEngine
        .allDrawMatchUps({ drawId, inContext: true })
        .matchUps.filter(
          (m) => m.matchUpStatus === 'TO_BE_PLAYED' && m.sides?.filter((s) => s.participantId).length === 2,
        );
      if (!ready.length) break;
      const matchUpId = ready[(seed + step) % ready.length].matchUpId;
      const matchUpStatus = step ? 'COMPLETED' : firstResults[seed % firstResults.length];
      const winningSide = matchUpStatus.startsWith('DOUBLE_') ? undefined : ((seed + step) % 2) + 1;
      const params = {
        drawId,
        matchUpId,
        propagateExitStatus: seed % 3 !== 1,
        outcome: { matchUpStatus, winningSide },
      };
      const result = tournamentEngine.setMatchUpStatus(params);
      if (result.error) throw new Error(JSON.stringify({ seed, drawType, matchUpId, error: result.error }));
    }
    const referenceDraw = getDraw(tournamentEngine);
    const row = { seed, drawType, drawDefinition: stripDrawRebuildEvidence(referenceDraw), referenceDraw };
    await emit(row);
    if (drawType === 'SINGLE_ELIMINATION')
      await emit({
        seed,
        drawType,
        drawDefinition: sideOnlyInput(referenceDraw, drawId),
        referenceDraw,
        verifyCoordinates: true,
      });
  }
}
