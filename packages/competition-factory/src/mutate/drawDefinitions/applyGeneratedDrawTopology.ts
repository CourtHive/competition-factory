import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { topologyVersion } from '@Helpers/drawTopology/topologyVersion';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { canonicalJson } from '@Tools/canonicalJson';
import { cloneData } from '@Tools/cloneState';
import {
  addMatchUpsNotice,
  deleteMatchUpsNotice,
  modifyDrawNotice,
  modifyMatchUpNotice,
} from '@Mutate/notifications/drawNotifications';

// constants and types
import { INVALID_VALUES, MISSING_DRAW_DEFINITION, SCORES_PRESENT } from '@Constants/errorConditionConstants';
import type { DrawDefinition, DrawLink, Event, Structure, Tournament } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

type ApplyArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structures: Structure[];
  links: DrawLink[];
  baseTopology: string;
  event?: Event;
};

export function applyGeneratedDrawTopology({
  drawDefinition,
  tournamentRecord,
  event,
  baseTopology,
  structures,
  links,
}: ApplyArgs): ResultType {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!Array.isArray(structures) || !Array.isArray(links) || !baseTopology) return { error: INVALID_VALUES };
  const candidate = { ...drawDefinition, ...cloneData({ structures, links }) };
  const current = topologyVersion(drawDefinition);
  if (current === topologyVersion(candidate)) return { ...SUCCESS };
  if (current !== baseTopology) return { error: INVALID_VALUES, info: 'draw topology changed since generation' };
  const validity = getDrawInconsistencies({ drawDefinition: candidate, tournamentRecord, event });
  if (!validity.valid) return { error: INVALID_VALUES, info: validity.inconsistencies };
  const before = getMatchUpsMap({ drawDefinition }).drawMatchUps;
  const after = getMatchUpsMap({ drawDefinition: candidate }).drawMatchUps;
  const byId = new Map(after.map((matchUp) => [matchUp.matchUpId, matchUp]));
  const existing = new Map(before.map((matchUp) => [matchUp.matchUpId, matchUp]));
  if (byId.size !== after.length) return { error: INVALID_VALUES };
  const changed = after.filter(
    (matchUp) =>
      existing.has(matchUp.matchUpId) && canonicalJson(existing.get(matchUp.matchUpId)) !== canonicalJson(matchUp),
  );
  const removed = before.filter((matchUp) => !byId.has(matchUp.matchUpId));
  const replaced = [...removed, ...changed.map((matchUp) => existing.get(matchUp.matchUpId)!)];
  if (replaced.some((matchUp) => matchUp.winningSide || checkScoreHasValue({ score: matchUp.score })))
    return { error: SCORES_PRESENT };
  const added = after.filter((matchUp) => !existing.has(matchUp.matchUpId));

  drawDefinition.structures = candidate.structures;
  drawDefinition.links = candidate.links;
  const context = { drawDefinition, tournamentId: tournamentRecord?.tournamentId, eventId: event?.eventId };
  if (removed.length) deleteMatchUpsNotice({ ...context, matchUpIds: removed.map((matchUp) => matchUp.matchUpId) });
  if (added.length) addMatchUpsNotice({ ...context, matchUps: added });
  for (const matchUp of changed) modifyMatchUpNotice({ ...context, matchUp });
  modifyDrawNotice(context);
  return { ...SUCCESS };
}
