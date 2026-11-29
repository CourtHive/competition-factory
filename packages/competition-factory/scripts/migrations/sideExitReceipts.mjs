import { isDeepStrictEqual } from 'node:util';

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = (value) => typeof value === 'string' && value.trim().length > 0;
const positional = (key) => key === '1' || key === '2';
const increment = (counts, name) => (counts[name] = (counts[name] ?? 0) + 1);

function qualified(key) {
  try {
    const parts = JSON.parse(key);
    return (
      Array.isArray(parts) &&
      parts.length === 3 &&
      ['winner', 'loser'].includes(parts[0]) &&
      identifier(parts[1]) &&
      identifier(parts[2]) &&
      JSON.stringify(parts) === key
    );
  } catch {
    return false;
  }
}

function children(parent, field) {
  const items = parent[field];
  if (items === undefined || items === null) return [];
  if (!Array.isArray(items) || items.some((item) => !object(item))) throw new Error('Invalid record collection');
  return items;
}

function* receivers(parent, structure, depth = 0, teamLine = false) {
  for (const match of children(parent, teamLine ? 'tieMatchUps' : 'matchUps')) {
    yield { match, structure, depth, teamLine };
    yield* receivers(match, structure, depth, true);
  }
  if (!teamLine) {
    for (const child of children(parent, 'structures')) yield* receivers(child, child, depth + 1);
  }
}

function collect(rows, counts) {
  const entries = [];
  for (const receiver of rows) {
    const { match } = receiver;
    for (const code of Array.isArray(match.matchUpStatusCodes) ? match.matchUpStatusCodes : []) {
      if (
        !object(code) ||
        ![1, 2].includes(code.sideNumber) ||
        !(Object.hasOwn(code, 'matchUpStatus') || Object.hasOwn(code, 'previousMatchUpStatus'))
      )
        continue;
      counts.legacyEntries++;
      if (!identifier(code.sourceMatchUpId)) counts.legacyWithoutOrigin++;
    }
    if (!Object.hasOwn(match, 'sideExitProvenance')) continue;
    if (!object(match.sideExitProvenance)) {
      counts.malformedFields++;
      continue;
    }
    for (const [key, entry] of Object.entries(match.sideExitProvenance)) {
      if (positional(key)) {
        counts.positional++;
        if (!identifier(entry?.sourceMatchUpId)) counts.positionalWithoutOrigin++;
        entries.push({ ...receiver, key, entry });
      } else if (qualified(key)) {
        counts.qualified++;
        if (!identifier(entry?.sourceMatchUpId)) counts.qualifiedWithoutOrigin++;
      } else {
        counts.malformedKeys++;
        if (!identifier(entry?.sourceMatchUpId)) counts.malformedKeysWithoutOrigin++;
      }
    }
  }
  return entries;
}

function uniqueById(rows, id) {
  const matches = rows.filter((row) => row.match.matchUpId === id);
  return matches.length === 1 ? matches[0] : undefined;
}

function readViews(readDraw, record, event, draw) {
  // The reader may populate caches or decorate its input. It receives only its own copy.
  const context = structuredClone({ tournamentRecord: record, event, drawDefinition: draw });
  const result = readDraw({ ...context, inContext: true, hydrateParticipants: false });
  if (result?.error || !Array.isArray(result?.matchUps)) throw new Error('Draw readback unavailable');
  const views = new Map();
  for (const match of result.matchUps) {
    if (!identifier(match.matchUpId) || views.has(match.matchUpId)) throw new Error('Ambiguous view identity');
    views.set(match.matchUpId, match);
  }
  return views;
}

function uniqueOwner(rows, structure) {
  return (
    identifier(structure?.structureId) &&
    new Set(rows.filter((row) => row.structure?.structureId === structure.structureId).map((row) => row.structure))
      .size === 1
  );
}

function assignedParticipant(structure, match, side) {
  if (
    !Number.isInteger(side?.drawPosition) ||
    side.drawPosition < 1 ||
    !identifier(side.participantId) ||
    !Array.isArray(match.drawPositions) ||
    !match.drawPositions.includes(side.drawPosition)
  )
    return false;
  const assignments = Array.isArray(structure.positionAssignments)
    ? structure.positionAssignments.filter(
        (item) => item && (item.drawPosition === side.drawPosition || item.participantId === side.participantId),
      )
    : [];
  return (
    assignments.length === 1 &&
    assignments[0].drawPosition === side.drawPosition &&
    assignments[0].participantId === side.participantId
  );
}

function fixedLoserRoute(draw, source, candidate) {
  const { match, structure } = candidate;
  const links = children(draw, 'links').filter(
    (link) =>
      link.linkType === 'LOSER' &&
      link.source?.structureId === source.structure.structureId &&
      link.source.roundNumber === source.match.roundNumber,
  );
  return (
    source.structure !== structure &&
    source.match.loserMatchUpId === match.matchUpId &&
    links.length === 1 &&
    !links[0].linkCondition &&
    links[0].target?.structureId === structure.structureId &&
    links[0].target.roundNumber === match.roundNumber &&
    ['TOP_DOWN', 'BOTTOM_UP'].includes(links[0].target.feedProfile)
  );
}

function proof(candidate, rows, views, event, draw) {
  const { match, structure, depth, teamLine, key, entry } = candidate;
  if (!object(entry)) return { reason: 'malformedPayload' };
  if (!identifier(entry.sourceMatchUpId)) return { reason: 'missingOrigin' };
  if (!structure || teamLine || depth !== 1 || event.eventType === 'TEAM' || match.matchUpType === 'TEAM')
    return { reason: 'unsupportedGeometry' };
  if (!identifier(match.matchUpId) || !uniqueById(rows, match.matchUpId)) return { reason: 'ambiguousReceiver' };
  const source = uniqueById(rows, entry.sourceMatchUpId);
  if (!source || source.match === match) return { reason: 'ambiguousOrigin' };
  if (
    !source.structure ||
    source.depth !== 1 ||
    source.teamLine ||
    source.match.matchUpType === 'TEAM' ||
    !uniqueOwner(rows, structure) ||
    !uniqueOwner(rows, source.structure)
  )
    return { reason: 'ambiguousStructure' };

  const previous = entry.previousMatchUpStatus;
  const singleExit = ['RETIRED', 'WALKOVER', 'DEFAULTED'].includes(previous);
  if (
    (!singleExit && previous !== 'COMPLETED') ||
    Object.keys(entry).some((field) => !['sourceMatchUpId', 'previousMatchUpStatus', 'matchUpStatus'].includes(field))
  ) {
    return { reason: 'unsupportedReceipt' };
  }
  const role = singleExit && entry.matchUpStatus === previous ? 'loser' : 'winner';
  if (
    role === 'winner' &&
    entry.matchUpStatus !== undefined &&
    !(previous === 'COMPLETED' && entry.matchUpStatus === 'COMPLETED')
  )
    return { reason: 'unsupportedReceipt' };
  if (
    source.match.matchUpStatus !== previous ||
    ![1, 2].includes(source.match.winningSide) ||
    !Number.isInteger(source.match.roundNumber) ||
    source.match.roundNumber < 1
  )
    return { reason: 'unverifiedOriginResult' };
  const donor = views.get(source.match.matchUpId);
  const target = views.get(match.matchUpId);
  if (
    donor?.structureId !== source.structure.structureId ||
    target?.structureId !== structure.structureId ||
    !isDeepStrictEqual(target.sideExitProvenance?.[key], entry)
  )
    return { reason: 'unverifiedReadback' };
  const outgoingSide = role === 'winner' ? source.match.winningSide : 3 - source.match.winningSide;
  const sent = donor.sides?.filter((side) => side.sideNumber === outgoingSide);
  const received = target.sides?.filter((side) => side.sideNumber === Number(key));
  if (
    sent?.length !== 1 ||
    received?.length !== 1 ||
    sent[0].participantId !== received[0].participantId ||
    !assignedParticipant(source.structure, source.match, sent[0]) ||
    !assignedParticipant(structure, match, received[0])
  ) {
    return { reason: 'unverifiedSeat' };
  }
  // A named origin may also have reached the same receiver through a relay. A second incoming
  // feeder carrying this participant leaves the immediate edge ambiguous, even when the status agrees.
  for (const [id, possible] of views) {
    if (id === donor.matchUpId) continue;
    const other = uniqueById(rows, id)?.match;
    const feedsHere = [
      possible.winnerMatchUpId,
      possible.loserMatchUpId,
      other?.winnerMatchUpId,
      other?.loserMatchUpId,
    ].includes(match.matchUpId);
    if (feedsHere && possible.sides?.some((side) => side.participantId === received[0].participantId)) {
      return { reason: 'ambiguousEdge' };
    }
  }
  if (role === 'winner') {
    if (
      source.structure !== structure ||
      source.match.winnerMatchUpId !== match.matchUpId ||
      match.roundNumber !== source.match.roundNumber + 1 ||
      sent[0].drawPosition !== received[0].drawPosition
    )
      return { reason: 'unverifiedDirectWinner' };
    const feeders = rows.filter(
      (row) => row.structure === structure && !row.teamLine && row.match.winnerMatchUpId === match.matchUpId,
    );
    if (
      feeders.length !== 2 ||
      feeders.some((row) => !identifier(row.match.matchUpId) || !uniqueById(rows, row.match.matchUpId)) ||
      feeders.filter((row) => row.match.drawPositions?.includes(sent[0].drawPosition)).length !== 1
    )
      return { reason: 'ambiguousEdge' };
  } else if (!fixedLoserRoute(draw, source, candidate)) return { reason: 'unverifiedLoserLink' };
  const destination = JSON.stringify([role, source.structure.structureId, source.match.matchUpId]);
  if (Object.hasOwn(match.sideExitProvenance, destination)) return { reason: 'keyCollision' };
  return { destination };
}

function migrateDraw(record, event, draw, readDraw, counts) {
  const rows = [...receivers(draw)];
  const candidates = collect(rows, counts);
  if (!candidates.length) return;
  const original = structuredClone(draw);
  let before;
  try {
    before = readViews(readDraw, record, event, draw);
  } catch {
    counts.unresolved.readbackUnavailable = (counts.unresolved.readbackUnavailable ?? 0) + candidates.length;
    return;
  }
  const changes = [];
  for (const candidate of candidates) {
    const { destination, reason } = proof(candidate, rows, before, event, draw);
    if (reason) increment(counts.unresolved, reason);
    else {
      const receipt = candidate.match.sideExitProvenance;
      receipt[destination] = receipt[candidate.key];
      delete receipt[candidate.key];
      changes.push(candidate);
    }
  }
  if (!changes.length) return;
  let unchanged = false;
  try {
    const after = readViews(readDraw, record, event, draw);
    unchanged = isDeepStrictEqual(after, before);
  } catch {
    // Preserve all original records if the projected draw cannot be read back.
  }
  if (unchanged) counts.moved += changes.length;
  else {
    const index = event.drawDefinitions.indexOf(draw);
    event.drawDefinitions[index] = original;
    counts.unresolved.projectionMismatch = (counts.unresolved.projectionMismatch ?? 0) + changes.length;
  }
}

/** Return a separate proposed record and aggregate dispositions for its stored receipts. */
export function migrateRecord(input, readDraw) {
  if (!object(input)) throw new Error('Invalid tournament record');
  const record = structuredClone(input);
  const counts = {
    positional: 0,
    qualified: 0,
    qualifiedWithoutOrigin: 0,
    malformedKeysWithoutOrigin: 0,
    malformedKeys: 0,
    malformedFields: 0,
    legacyEntries: 0,
    legacyWithoutOrigin: 0,
    positionalWithoutOrigin: 0,
    moved: 0,
    unresolved: {},
  };
  const noDraw = (root) => {
    for (const candidate of collect([...receivers(root)], counts)) {
      increment(counts.unresolved, identifier(candidate.entry?.sourceMatchUpId) ? 'missingDraw' : 'missingOrigin');
    }
  };
  noDraw(record);
  for (const event of children(record, 'events')) {
    noDraw(event);
    for (const draw of children(event, 'drawDefinitions')) migrateDraw(record, event, draw, readDraw, counts);
  }
  return { record, counts };
}
