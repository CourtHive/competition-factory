import { liveNoticeEffects, nextUpdatedAt } from '@Mutate/notifications/drawNotifications';
import { addNotice } from '@Global/state/globalState';
import { planFieldWrite } from '@Mutate/planCommit';
import { dropStaleStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { dropLegacyStatusCodes } from '@Helpers/drawTopology/legacyStatusCodes';
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';

/** Keep the ordinary draw/match notice envelopes and once-per-engine-call stamp rules. */
export function replacementEffects(drawDefinition?: DrawDefinition) {
  const writes: (() => void)[] = [];
  type Notice = Parameters<typeof addNotice>[0];
  const notices: (Notice | (() => Notice))[] = [];
  const ledger = liveNoticeEffects.getCapturedStamps();
  const stamps = new Map<object, string>();
  const effects = {
    ...liveNoticeEffects,
    addNotice: (notice: Parameters<typeof addNotice>[0]) => {
      notices.push(notice);
    },
    planStamp(entity: { updatedAt?: string | Date; matchUpStatusCodes?: unknown }) {
      // a matchUp's pre-8.0.0 positional codes go with the planned write that touches it (`dropLegacyStatusCodes`)
      if (entity.matchUpStatusCodes !== undefined) writes.push(() => dropLegacyStatusCodes(entity));
      // ...and so do reasons that no longer describe its result (`dropStaleStatusReasons`)
      if ('matchUpId' in entity) writes.push(() => dropStaleStatusReasons(entity as MatchUp, drawDefinition));
      if (ledger && (ledger.has(entity) || stamps.has(entity))) return;
      const previous = stamps.get(entity) ?? entity.updatedAt;
      const value = nextUpdatedAt(previous, liveNoticeEffects.readClock({ kind: 'updatedAt', target: entity }));
      stamps.set(entity, value);
      writes.push(planFieldWrite(entity, 'updatedAt', value));
      if (ledger)
        writes.push(() => {
          ledger.add(entity);
        });
    },
  };
  return { writes, notices, effects };
}
