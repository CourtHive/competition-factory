import type { ParticipantMap, PolicyDefinitions } from './factoryTypes';
import type { Tournament, Venue } from './tournamentTypes';
import type { HydratedMatchUp } from './hydrated';

export type ReportColumn = {
  key: string;
  title: string;
  type?: 'string' | 'number' | 'boolean' | 'date';
  width?: number;
  headerWordWrap?: boolean;
  // Size the column to its content (header + longest value) and do not let it
  // absorb spare table width — consumers keep other columns flexible instead.
  fitData?: boolean;
};

export type ReportDefinition = {
  reportId: string;
  name: string;
  description: string;
  category: string;
  source?: 'factory' | 'server';
};

/** what `generateReport` passes to a report: each reads the keys it uses and ignores the rest */
export type ReportParameters = {
  /** the venue's offset from UTC, for the timing reports' local times */
  utcOffsetMinutes?: number;
  timeZone?: string;
  policyDefinitions?: PolicyDefinitions;
  /** the participant experience report's "now" */
  asOfMs?: number;
};

/** one cell of a report row: what its column's `type` names, or empty */
export type ReportCell = string | number | boolean | null | undefined;

export type ReportResult = {
  reportId: string;
  generatedAt: string;
  parameters?: ReportParameters;
  columns: ReportColumn[];
  /** one cell per column, keyed by the column's `key` */
  rows: Record<string, ReportCell>[];
  /** totals and detail beside the rows: each report its own (counts, id lists, nested reports) */
  summary?: Record<string, unknown>;
};

export type ReportAvailability = ReportDefinition & {
  computableNow: boolean;
};

export type ReportContext = {
  tournamentRecord: Tournament;
  participantMap?: ParticipantMap;
  matchUps?: HydratedMatchUp[];
  venues?: Venue[];
};
