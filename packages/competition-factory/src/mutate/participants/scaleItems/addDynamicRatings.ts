import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { recordMethod } from '@Mutate/simulation/scenarioRecorder';
import { planEligibleScaleItem } from './addScaleItems';

// constants
import { OBJECT, OF_TYPE, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import type { ResultType, ScaleItem } from '@Types/factoryTypes';
import { PARTICIPANT_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { Participant, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

type AddDynamicRatingsArgs = {
  tournamentRecord: Tournament;
  /** each participant's new scale item, keyed by participantId: what `generateDynamicRatings` returns */
  modifiedScaleValues: Record<string, ScaleItem>;
  removePriorValues?: boolean;
};

export function addDynamicRatings(params: AddDynamicRatingsArgs): ResultType {
  const paramsCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORD]: true },
    { modifiedScaleValues: true, [OF_TYPE]: OBJECT },
  ]);
  if (paramsCheck.error) return paramsCheck;

  return writeRatingBatch(params);
}

export function writeRatingBatch(
  { tournamentRecord, modifiedScaleValues, removePriorValues }: AddDynamicRatingsArgs,
  captureStoredValues = false,
): ResultType {
  const participantIds = Object.keys(modifiedScaleValues);
  const participants = participantIds.map((participantId) =>
    tournamentRecord.participants?.find((participant) => participant.participantId === participantId),
  );
  const missing = participantIds.filter((_, index) => !participants[index]);
  if (missing.length) return { error: PARTICIPANT_NOT_FOUND, info: `ratings not written: ${missing.join(', ')}` };

  const writes: (() => void)[] = [];
  const notices: Parameters<typeof modifyParticipantsNotice>[0][] = [];
  const appends = removePriorValues
    ? undefined
    : new Map<NonNullable<Participant['timeItems']>, NonNullable<Participant['timeItems']>>();
  for (const participant of participants as Participant[]) {
    const scaleItem = modifiedScaleValues[participant.participantId];
    const plan = planEligibleScaleItem(
      {
        scaleItem,
        removePriorValues,
        participant,
      },
      appends,
    );
    if ('error' in plan) return plan;
    const { commit, valueChanged } = plan;
    if (commit) {
      const payload = { tournamentId: tournamentRecord.tournamentId, participants: [participant] };
      writes.push(() => {
        const changed = commit() ?? valueChanged;
        if (changed) {
          // Capture this append before another participant appends to the same
          // borrowed array.
          if (captureStoredValues) {
            const entry = participant.timeItems?.at(-1);
            scaleItem.scaleValue = entry?.itemValue;
            if (scaleItem.scaleDate !== entry?.itemDate) scaleItem.scaleDate = entry?.itemDate;
          }
          notices.push(payload);
        }
      });
    }
  }
  recordMethod('addDynamicRatings', { modifiedScaleValues, removePriorValues });
  for (const write of writes) write();
  for (const notice of notices) modifyParticipantsNotice(notice);
  return { ...SUCCESS };
}
