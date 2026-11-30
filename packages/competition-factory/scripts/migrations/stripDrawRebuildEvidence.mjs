// These clocks can reveal mutation order. Scheduled times and provider payloads are draw data.
const children = [
  'structures',
  'matchUps',
  'tieMatchUps',
  'positionAssignments',
  'seedAssignments',
  'entries',
  'sides',
  'score',
  'sets',
  'games',
  'points',
  'links',
  'factory',
  'lineUp',
  'checkIns',
];
function stripClocks(entity) {
  if (!entity || typeof entity !== 'object') return;
  if (Array.isArray(entity)) return entity.forEach(stripClocks);
  delete entity.createdAt;
  delete entity.updatedAt;
  delete entity.timeStamp;
  for (const ext of entity.extensions ?? []) {
    delete ext.createdAt;
    if (ext.name === 'factory' && ext.value && typeof ext.value === 'object') delete ext.value.timeStamp;
  }
  for (const item of entity.timeItems ?? []) {
    delete item.createdAt;
    delete item.itemDate;
  }
  for (const key of children) stripClocks(entity[key]);
}

/**
 * Produce a detached, blinded test input from a known draw. Both masks are enabled by default.
 * @param {import('../../src/types/tournamentTypes').DrawDefinition} snapshot
 * @param {{provenance?: boolean, timestamps?: boolean}} [options]
 */
export function stripDrawRebuildEvidence(snapshot, { provenance = true, timestamps = true } = {}) {
  const draw = structuredClone(snapshot);
  if (timestamps) stripClocks(draw);
  function stripMatch(match) {
    if (timestamps && match.schedule) delete match.schedule.scoredTime;
    if (provenance) {
      delete match.sideExitProvenance;
      // Keep actual legacy scoring codes and their side slots. Remove only their origin evidence.
      if (match.matchUpStatusCodes)
        match.matchUpStatusCodes = match.matchUpStatusCodes.map((entry) => {
          if (!entry || typeof entry !== 'object') return entry;
          if (!('sourceMatchUpId' in entry || 'previousMatchUpStatus' in entry || 'matchUpStatus' in entry))
            return entry;
          delete entry.matchUpStatus;
          delete entry.previousMatchUpStatus;
          if ('sourceMatchUpId' in entry) delete entry.sourceMatchUpId;
          return entry.code === undefined && Object.keys(entry).every((k) => k === 'sideNumber') ? '' : entry;
        });
    }
    match.tieMatchUps?.forEach(stripMatch);
  }
  function stripStructure(s) {
    if (provenance)
      for (const a of s.positionAssignments ?? []) {
        delete a.byeFromPropagation;
        delete a.declinedParticipantId;
        delete a.declinedMatchUpId;
      }
    s.matchUps?.forEach(stripMatch);
    s.structures?.forEach(stripStructure);
  }
  draw.matchUps?.forEach(stripMatch);
  draw.structures?.forEach(stripStructure);
  return draw;
}

// Preserve side numbering and identities from the independent read model before hiding the coordinates.
export function sideOnlyRebuildInput(reference, matchUps) {
  const input = stripDrawRebuildEvidence(reference);
  const views = new Map(matchUps.map((m) => [m.matchUpId, m]));
  for (const structure of input.structures) {
    delete structure.positionAssignments;
    for (const m of structure.matchUps) {
      const stored = m.sides ?? [];
      m.sides = views.get(m.matchUpId).sides.map(({ sideNumber, participantId }) => {
        const side = { ...stored.find((s) => s.sideNumber === sideNumber), sideNumber, participantId };
        delete side.drawPosition;
        return side;
      });
      delete m.drawPositions;
      delete m.winnerMatchUpId;
      delete m.loserMatchUpId;
    }
  }
  return input;
}
