import { STORAGE_DIR, existingRecordFile } from './tournamentRecordFile';
import { UTF8 } from '@Server/common/constants/app';
import * as fs from 'fs';

export async function findTournamentRecord({ tournamentId }: { tournamentId: string }) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });

  const tournamentFile = existingRecordFile(tournamentId);
  if (tournamentFile) {
    const record = fs.readFileSync(tournamentFile, UTF8);
    const tournamentRecord = JSON.parse(record.trim() || '{}');
    return { tournamentRecord };
  } else {
    return { error: 'Tournament not found' };
  }
}
