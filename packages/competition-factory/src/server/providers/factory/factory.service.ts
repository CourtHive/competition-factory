import { queryTournamentRecords } from './functions/queryTournamentRecords';
import { checkEngineError } from '@Server/common/errors/engineError';
import { executionQueue as eq } from './functions/executionQueue';
import { recordStorage } from '@Server/data/fileSystem';
import { askEngine } from '@Assemblies/engines/ask';
import { Injectable } from '@nestjs/common';

// types
import type { QueryTournamentRecordsPayload } from './functions/queryTournamentRecords';
import type { RemoveTournamentRecordsDto } from './dto/removeTournamentRecords.dto';
import type { FetchTournamentRecordsDto } from './dto/fetchTournamentRecords.dto';
import type { SaveTournamentRecordsDto } from './dto/saveTournamentRecords.dto';
import type { GenerateTournamentRecordArgs } from '@Types/mocksTypes';
import type { ExecutionQueueDto } from './dto/executionQueue.dto';

@Injectable()
export class FactoryService {
  getVersion(): any {
    const version = askEngine.version();
    return { version };
  }

  async executionQueue(params: ExecutionQueueDto) {
    const result = await eq(params);
    checkEngineError(result);
    return result;
  }

  async fetchTournamentRecords(params: FetchTournamentRecordsDto) {
    return await recordStorage.fetchTournamentRecords(params);
  }

  async generateTournamentRecord(params?: GenerateTournamentRecordArgs) {
    return recordStorage.generateTournamentRecord(params);
  }

  async queryTournamentRecords(params: QueryTournamentRecordsPayload) {
    return await queryTournamentRecords(params);
  }

  async removeTournamentRecords(params: RemoveTournamentRecordsDto) {
    return await recordStorage.removeTournamentRecords(params);
  }

  async saveTournamentRecords(params: SaveTournamentRecordsDto) {
    return await recordStorage.saveTournamentRecords(params);
  }
}
