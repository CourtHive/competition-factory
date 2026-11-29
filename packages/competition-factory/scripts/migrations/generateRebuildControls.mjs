// Supply both runtimes explicitly so a sibling link cannot silently select the wrong Factory.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { once } from 'node:events';

const [oldPath, newPath, count = '16'] = process.argv.slice(2);
const seedCount = Number(count);
if (!oldPath || !newPath || !Number.isSafeInteger(seedCount) || seedCount < 1) {
  throw new Error('Usage: node generateRebuildControls.mjs old-factory.cjs new-factory.cjs [seeds] > draws.jsonl');
}
const require = createRequire(import.meta.url);
const legacy = require(resolve(oldPath));
const current = require(resolve(newPath));
if (legacy.tournamentEngine === current.tournamentEngine) throw new Error('The control requires two separate runtimes');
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

for (let seed = 1; seed <= seedCount; seed++) {
  for (const drawType of drawTypes) {
    const drawSize = seed % 4 ? 8 : 16;
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = legacy.mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize, participantsCount: seed % 3 ? drawSize : drawSize - 2, drawType }],
      nonRandom: seed,
    });
    const engines = [legacy.tournamentEngine, current.tournamentEngine];
    for (const engine of engines) engine.setState(structuredClone(tournamentRecord));
    const commands = [];
    for (let step = 0; step <= seed % 8; step++) {
      const ready = engines[0]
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
      const results = engines.map((engine) => engine.setMatchUpStatus(structuredClone(params)));
      if (results.some((r) => !!r.error !== !!results[0].error))
        throw new Error(JSON.stringify({ seed, drawType, params, results }));
      if (!results[0].error) commands.push(params);
    }
    const row = { seed, drawType, commands, drawDefinition: getDraw(engines[0]), referenceDraw: getDraw(engines[1]) };
    if (!process.stdout.write(JSON.stringify(row) + '\n')) await once(process.stdout, 'drain');
  }
}
