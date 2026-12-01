import { buildQueryFacade, buildFacade, createEventBus, inspect, dryRun, explain } from '@Forge/index';
import { createTournamentRecord } from '@Generators/tournamentRecords/createTournamentRecord';
import { setClock, setCompetitionClock, type CompetitionTimeProvider } from '@Tools/clock';
import { getLoadedFootprint, markLoadedFootprint } from '@Global/state/loadedFootprint';
import { methodImporter } from '@Assemblies/engines/parts/methodImporter';
import { processResult } from '@Assemblies/engines/parts/processResult';
import { ENGINE_ROUTE_REMOVED, methodRemoved } from '@Global/state/methodRemoved';
import { schemaWriteModeRemoved } from '@Global/state/schemaWriteModeRemoved';
import { availabilityMethodRemoved } from '@Global/state/availabilityMethodRemoved';
import { factoryVersion } from '@Functions/global/factoryVersion';
import { setRandomSource } from '@Tools/prng';
import {
  getState,
  getTournament,
  removeUnlinkedTournamentRecords,
  setState,
  setTournamentRecord,
} from '@Assemblies/engines/parts/stateMethods';
import {
  setDeepCopy,
  setDevContext,
  getDevContext,
  setStampScope,
  getStampScope,
  setSaveDrawDeletions,
  getSaveDrawDeletions,
  setAuditAuthorityServer,
  getAuditAuthorityServer,
  removeTournamentRecord,
  setTournamentRecords,
  setTournamentId,
  getTournamentId,
  getTournamentRecord,
} from '@Global/state/globalState';

// constants and types
import { INVALID_VALUES, MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import type { LoadedFootprint } from '@Global/state/loadedFootprint';
import type { StampScope } from '@Constants/stampScopeConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { FactoryEngine } from '@Types/factoryTypes';

export function engineStart(engine: FactoryEngine, engineInvoke: any): void {
  engine.importMethods = (methods, collections, depth, global) =>
    methodImporter(engine, engineInvoke, methods, collections, depth, global);
  engine.getTournament = (params?) => getTournament(params);
  engine.getState = (params?) =>
    getState({
      convertExtensions: params?.convertExtensions,
      removeExtensions: params?.removeExtensions,
    });
  const refuseAvailabilityMethod = (method: string) => {
    const result = availabilityMethodRemoved(method);
    processResult(engine, result);
    return result;
  };
  engine.todsAvailabilityToBlocks = () => refuseAvailabilityMethod('todsAvailabilityToBlocks');
  engine.dateAvailabilityToBlocks = () => refuseAvailabilityMethod('dateAvailabilityToBlocks');
  engine.version = () => factoryVersion();
  engine.reset = () => {
    setTournamentRecords({});
    return processResult(engine);
  };
  engine.devContext = (contextCriteria) => {
    setDevContext(contextCriteria);
    return processResult(engine);
  };
  engine.getDevContext = (contextCriteria) => getDevContext(contextCriteria);
  const removedWriteMode = (method: 'schemaWriteMode' | 'getSchemaWriteMode') => {
    const result = schemaWriteModeRemoved(method);
    processResult(engine, result);
    return result;
  };
  engine.schemaWriteMode = () => removedWriteMode('schemaWriteMode');
  engine.getSchemaWriteMode = () => removedWriteMode('getSchemaWriteMode');
  // removed in 8.0.0: the names stay, so a remaining call is told so (METHOD_REMOVED) rather than broken
  const removed = (method: string, migration?: string) => {
    const result = methodRemoved(method, undefined, migration);
    processResult(engine, result);
    return result;
  };
  engine.outcomePipeline = () => {
    return removed('outcomePipeline');
  };
  engine.getOutcomePipeline = () => {
    return removed('getOutcomePipeline');
  };
  engine.addFinishingRounds = () => removed('addFinishingRounds', ENGINE_ROUTE_REMOVED);
  engine.analyzeSequence = () => removed('analyzeSequence', ENGINE_ROUTE_REMOVED);
  engine.createMatchUp = () => removed('createMatchUp', ENGINE_ROUTE_REMOVED);
  engine.deduceMatchUpFormat = () => removed('deduceMatchUpFormat', ENGINE_ROUTE_REMOVED);
  engine.enrichPointHistory = () => removed('enrichPointHistory', ENGINE_ROUTE_REMOVED);
  engine.exportMatchUpJSON = () => removed('exportMatchUpJSON', ENGINE_ROUTE_REMOVED);
  engine.getQuickStats = () => removed('getQuickStats', ENGINE_ROUTE_REMOVED);
  engine.getSetScoreString = () => removed('getSetScoreString', ENGINE_ROUTE_REMOVED);
  engine.groupByMatch = () => removed('groupByMatch', ENGINE_ROUTE_REMOVED);
  engine.inferServeSide = () => removed('inferServeSide', ENGINE_ROUTE_REMOVED);
  engine.mcpValidator = () => removed('mcpValidator', ENGINE_ROUTE_REMOVED);
  engine.parseCSV = () => removed('parseCSV', ENGINE_ROUTE_REMOVED);
  engine.parseMCPPoint = () => removed('parseMCPPoint', ENGINE_ROUTE_REMOVED);
  engine.pbpValidator = () => removed('pbpValidator', ENGINE_ROUTE_REMOVED);
  engine.resolvePointValue = () => removed('resolvePointValue', ENGINE_ROUTE_REMOVED);
  engine.shotParser = () => removed('shotParser', ENGINE_ROUTE_REMOVED);
  engine.shotSplitter = () => removed('shotSplitter', ENGINE_ROUTE_REMOVED);
  engine.validateMCPMatch = () => removed('validateMCPMatch', ENGINE_ROUTE_REMOVED);
  engine.validateMatchUp = () => removed('validateMatchUp', ENGINE_ROUTE_REMOVED);
  engine.isAggregateFormat = () => removed('isAggregateFormat', ENGINE_ROUTE_REMOVED);
  engine.isValid = () => removed('isValid', ENGINE_ROUTE_REMOVED);
  engine.validateMatchUpFormat = () => removed('validateMatchUpFormat', ENGINE_ROUTE_REMOVED);
  engine.addGoesTo = () => removed('addGoesTo', ENGINE_ROUTE_REMOVED);
  engine.generateDrawStructuresAndLinks = () => removed('generateDrawStructuresAndLinks', ENGINE_ROUTE_REMOVED);
  engine.getDrawCompleteness = () => removed('getDrawCompleteness', ENGINE_ROUTE_REMOVED);
  engine.getDrawDefinitionTimeItem = () => removed('getDrawDefinitionTimeItem', ENGINE_ROUTE_REMOVED);
  engine.getDrawStructures = () => removed('getDrawStructures', ENGINE_ROUTE_REMOVED);
  engine.getDrawTypeCoercion = () => removed('getDrawTypeCoercion', ENGINE_ROUTE_REMOVED);
  engine.getPositionsPlayedOff = () => removed('getPositionsPlayedOff', ENGINE_ROUTE_REMOVED);
  engine.hasLuckyRounds = () => removed('hasLuckyRounds', ENGINE_ROUTE_REMOVED);
  engine.predictDrawCompetitiveBands = () => removed('predictDrawCompetitiveBands', ENGINE_ROUTE_REMOVED);
  engine.updateTeamLineUp = () => removed('updateTeamLineUp', ENGINE_ROUTE_REMOVED);
  engine.validatePlayoffGroups = () => removed('validatePlayoffGroups', ENGINE_ROUTE_REMOVED);
  engine.applyDerivedRankings = () => removed('applyDerivedRankings', ENGINE_ROUTE_REMOVED);
  engine.getAwardPoints = () => removed('getAwardPoints', ENGINE_ROUTE_REMOVED);
  engine.isTournamentPublished = () => removed('isTournamentPublished', ENGINE_ROUTE_REMOVED);
  engine.isTournamentVisible = () => removed('isTournamentVisible', ENGINE_ROUTE_REMOVED);
  engine.isVisiblyPublished = () => removed('isVisiblyPublished', ENGINE_ROUTE_REMOVED);
  engine.getParticipantPoints = () => removed('getParticipantPoints', ENGINE_ROUTE_REMOVED);
  engine.getQualityWinPoints = () => removed('getQualityWinPoints', ENGINE_ROUTE_REMOVED);
  engine.validateTieFormat = () => removed('validateTieFormat', ENGINE_ROUTE_REMOVED);
  engine.remapDrawDefinitionMatchUpIds = () => removed('remapDrawDefinitionMatchUpIds', ENGINE_ROUTE_REMOVED);
  engine.validateCollectionDefinition = () => removed('validateCollectionDefinition', ENGINE_ROUTE_REMOVED);
  engine.setMatchUpState = () => {
    return removed('setMatchUpState', ENGINE_ROUTE_REMOVED);
  };
  engine.stampScope = (scope?: StampScope) => {
    const result = setStampScope(scope);
    return processResult(engine, result);
  };
  engine.getStampScope = () => getStampScope();
  // partial-record mode: mark the active record (or `tournamentId`'s) as holding only `footprint`; none clears the mark
  engine.loadedFootprint = (footprint?: LoadedFootprint, tournamentId?: string) => {
    const record = getTournamentRecord(tournamentId ?? getTournamentId());
    if (!record) return processResult(engine, { error: MISSING_TOURNAMENT_RECORD });
    if (footprint !== undefined && !Array.isArray(footprint?.shards))
      return processResult(engine, { error: INVALID_VALUES });
    markLoadedFootprint(record, footprint);
    return processResult(engine, { ...SUCCESS });
  };
  engine.getLoadedFootprint = (tournamentId?: string) =>
    getLoadedFootprint(getTournamentRecord(tournamentId ?? getTournamentId()));
  engine.saveDrawDeletions = (flag) => {
    const result = setSaveDrawDeletions(flag);
    return processResult(engine, result);
  };
  engine.getSaveDrawDeletions = () => getSaveDrawDeletions();
  engine.auditAuthorityServer = (flag) => {
    const result = setAuditAuthorityServer(flag);
    return processResult(engine, result);
  };
  engine.getAuditAuthorityServer = () => getAuditAuthorityServer();
  // Determinism hooks (golden corpus C1b). Process-wide, like schemaWriteMode: a run
  // configuration, not request state. No argument restores the default.
  engine.setRandomSource = (source) => {
    const result = setRandomSource(source);
    return processResult(engine, result);
  };
  engine.setClock = (clock) => {
    const result = setClock(clock);
    return processResult(engine, result);
  };
  engine.setCompetitionClock = (provider?: CompetitionTimeProvider) => {
    const result = setCompetitionClock(provider);
    return processResult(engine, result);
  };
  engine.newTournamentRecord = (params = {}) => {
    const result = createTournamentRecord(params);
    const tournamentId = result.tournamentId;
    if (result.error) return result;
    setTournamentRecord(result);
    setTournamentId(tournamentId);
    return { ...SUCCESS, tournamentId };
  };
  engine.setState = (records, deepCopyOption, deepCopyAttributes) => {
    setDeepCopy(deepCopyOption, deepCopyAttributes);
    const result = setState(records, deepCopyOption);
    return processResult(engine, result);
  };
  engine.setTournamentId = (tournamentId) => setTournamentId(tournamentId);
  engine.getTournamentId = () => getTournamentId();
  engine.setTournamentRecord = (tournamentRecord, deepCopyOption, deepCopyAttributes) => {
    setDeepCopy(deepCopyOption, deepCopyAttributes);
    const result = setTournamentRecord(tournamentRecord, deepCopyOption);
    return processResult(engine, result);
  };
  engine.removeTournamentRecord = (tournamentId) => {
    const result = removeTournamentRecord(tournamentId);
    return processResult(engine, result);
  };
  engine.removeUnlinkedTournamentRecords = () => {
    const result = removeUnlinkedTournamentRecords();
    return processResult(engine, result);
  };
  // Developer-JOY facades (forge) — see `src/forge/{q,inspect,bus}.ts`.
  // The query facade is built lazily-wired: it holds a closure over `engine`,
  // so it picks up governor methods that get added after engineStart returns.
  engine.q = buildQueryFacade(engine);
  engine.inspect = () => inspect();
  // Preview and preflight dispatch in a private child scope.
  engine.dryRun = (directives) => dryRun(engine, directives);
  engine.explain = (method, params) => explain(engine, method, params);
  const bus = createEventBus();
  engine.on = bus.on;
  engine.once = bus.once;
  engine.off = bus.off;
  engine.waitFor = bus.waitFor;
  engine.build = buildFacade(engine);
}
