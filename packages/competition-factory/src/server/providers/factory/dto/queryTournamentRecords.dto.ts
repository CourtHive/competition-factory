import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class QueryTournamentRecordsDto {
  @ApiPropertyOptional()
  tournamentIds?: string[];

  @ApiPropertyOptional()
  tournamentId?: string;

  /** the query engine method to call: the endpoint already required it, the DTO did not name it */
  @ApiProperty()
  method!: string;

  @ApiProperty()
  params: any;
}
