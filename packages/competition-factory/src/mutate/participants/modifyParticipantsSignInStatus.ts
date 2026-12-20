import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { addParticipantPresenceAttestation } from '@Mutate/timeItems/addTimeItem';
import { validatePresenceAttribution } from '@Query/participant/presencePolicy';
import { buildAttestation } from '@Mutate/presence/buildAttestation';
import { latestPresenceState } from '@Acquire/presenceAttestations';
import { requireParams } from '@Helpers/parameters/requireParams';
import { getParticipantId } from '@Functions/global/extractors';
import { operatorArrival } from '@Query/participant/operatorArrival';
import { nowIso } from '@Tools/clock';

// constants and types
import { SIGNED_IN, SIGNED_OUT } from '@Constants/participantConstants';
import { TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import type { Attribution } from '@Types/presenceTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { Participant, Tournament } from '@Types/tournamentTypes';
import {
  INVALID_ATTRIBUTION,
  INVALID_VALUES,
  MISSING_PARTICIPANTS,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';

/**
 * Record arrival at — or departure from — the TOURNAMENT. Distinct from per-matchUp check-in, which is
 * one matchUp and lives on the matchUp (D4a: never both on one operator control).
 *
 * CODES first-class as of 7.0.0: writes a `PresenceAttestation` to `participant.presence` rather than a
 * `SIGN_IN_STATUS` timeItem.
 *
 * `occurredAt` — ISO string recording when the sign-in actually HAPPENED, as opposed to when this
 * instance wrote it. Defaults to now, so existing callers are unaffected. Before the promotion this
 * parameter had to OVERWRITE the timeItem's `createdAt`, which was simultaneously the value's timestamp
 * and the ordering key; `occurredAt` and `recordedAt` are now separate fields and only the first
 * resolves presence.
 *
 * `attributedTo` — who attested it. A desk operator, or a declared name and number for somebody not in
 * the record at all.
 */
export function modifyParticipantsSignInStatus({
  tournamentRecord,
  participantIds,
  arrivalDay,
  attributedTo,
  signInState,
  occurredAt,
  notes,
}: {
  tournamentRecord?: Tournament;
  participantIds: string[];
  /** Opt in to one presence history per venue-local calendar day. The event is still tournament-wide. */
  arrivalDay?: { venueId: string; date: string };
  attributedTo?: Attribution;
  signInState: string;
  occurredAt?: string;
  notes?: string;
}) {
  const paramsCheck = requireParams({ tournamentRecord }, [TOURNAMENT_RECORD]);
  if (paramsCheck.error) return paramsCheck;
  if (!Array.isArray(participantIds)) return { error: MISSING_VALUE };

  const validSignInState = [SIGNED_IN, SIGNED_OUT].includes(signInState);
  if (!validSignInState) return { error: INVALID_VALUES, signInState };

  const participants = tournamentRecord!.participants ?? [];
  if (!participants.length) return { error: MISSING_PARTICIPANTS };

  const allParticipantIds = new Set(participants.map(getParticipantId));
  const invalidParticipantIds = participantIds.filter((participantId) => !allParticipantIds.has(participantId));
  if (invalidParticipantIds.length) return { error: INVALID_VALUES, context: { invalidParticipantIds } };

  const modifiedParticipants: Participant[] = participants.filter(({ participantId }) =>
    participantIds.includes(participantId),
  );
  // One instant for the whole batch: a bulk sign-in is a single operator action, and letting each
  // entry take its own clock reading would order them arbitrarily within the same second.
  const batchOccurredAt = occurredAt ?? nowIso();

  // Signing in when already signed in is not a new fact, and recording it as one would fill the log
  // with entries that change nothing while making "how many times did they present?" unanswerable.
  // Preserves the pre-promotion `duplicateValues: false` semantics, which suppressed a write whose
  // value equalled the latest. The matchUp check-in path has its own equivalent guard.
  const day =
    arrivalDay &&
    operatorArrival({
      tournamentRecord: tournamentRecord!,
      venueId: arrivalDay.venueId,
      occurredAt: batchOccurredAt,
      participantIds,
    });
  if (arrivalDay !== undefined && (!day || day.date !== arrivalDay.date)) return { error: INVALID_VALUES };
  const today = day && new Set(day.participants.filter((row) => row.present).map((row) => row.participantId));
  const changing = modifiedParticipants.filter((participant) =>
    today
      ? today.has(participant.participantId) !== (signInState === SIGNED_IN)
      : latestPresenceState(participant) !== signInState,
  );

  // Every attester is checked before any participant is written: the rule depends on each participant's role, so a
  // batch refused for a later participant would otherwise keep the sign-ins already recorded for earlier ones.
  for (const participant of changing) {
    // ⚠️ No `category` is passed, and it is not an omission. Sign-in is TOURNAMENT-wide: a participant
    // may be entered in several events with different categories, so there is no single category whose
    // allowance would apply. `byCategory` is therefore meaningful for `matchCheckIn` only, where the
    // matchUp names exactly one event. A federation wanting a junior-specific sign-in rule should scope
    // it by ROLE, or attach the policy to the event.
    //
    // `expectation` is not consulted; only `onInvalid: 'reject'` blocks. See checkInParticipant.
    const attribution = validatePresenceAttribution({
      fact: 'signIn',
      tournamentRecord,
      attributedTo,
      participant,
    });
    if (!attribution.valid && attribution.onInvalid === 'reject') {
      return {
        error: INVALID_ATTRIBUTION,
        context: { participantId: participant.participantId, reason: attribution.reason },
      };
    }
  }

  for (const { participantId } of changing) {
    const result = addParticipantPresenceAttestation({
      attestation: buildAttestation({
        occurredAt: batchOccurredAt,
        state: signInState as any,
        participantId,
        attributedTo,
        notes,
      }),
      disableNotice: true, // this fn batch-dispatches MODIFY_PARTICIPANTS below
      tournamentRecord,
      participantId,
    } as Parameters<typeof addParticipantPresenceAttestation>[0]);
    if (result.error) return result;
  }

  // announced (and so factory-stamped) whether or not anything subscribes: gated on the subscription, the stored
  // record depended on who was listening
  if (modifiedParticipants.length && (!day || changing.length)) {
    modifyParticipantsNotice({
      tournamentId: tournamentRecord!.tournamentId,
      participants: modifiedParticipants,
    });
  }

  return { ...SUCCESS };
}
