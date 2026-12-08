import { findExtension } from '@Helpers/extensions/findExtension';

// constants and types
import { ErrorType, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { QueueMethod, TournamentRecords } from '@Types/factoryTypes';
import { Extension } from '@Types/tournamentTypes';

/**
 * Specific to deployments where both client and server are running competitionEngine.
 *
 * Supports execution model where client makes local updates which are not communicated to server and then...
 * ...when client is ready to communicate extension updates to server it requests an array of update methods
 * This method is "wrapped" by other methods which pass in `extensionName`
 */

type GetExtensionUpdateArgs = {
  tournamentRecords: TournamentRecords;
  extensionName: string;
  // CODES: when the extension has been promoted to a first-class group leaf
  // (e.g. SCHEDULE_TIMING → scheduling.timing) NATIVE records carry no legacy
  // extension. Pass the promoted location so the sync method is still emitted.
  firstClass?: { groupAttribute: string; leafAttribute: string };
};

export function getExtensionUpdate({
  tournamentRecords,
  extensionName,
  firstClass,
}: GetExtensionUpdateArgs): { error?: ErrorType } | { methods: QueueMethod[] } {
  if (typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };

  const methods: QueueMethod[] = [];
  const tournamentExtensions: { tournamentId: string; extension?: Extension }[] = [];
  for (const tournamentRecord of Object.values(tournamentRecords)) {
    tournamentExtensions.push({
      extension: currentExtension({ tournamentRecord, extensionName, firstClass }),
      tournamentId: tournamentRecord.tournamentId,
    });
    const tournamentEvents = tournamentRecord.events ?? [];

    for (const event of tournamentEvents) {
      const { eventId } = event;
      const { extension } = findExtension({
        name: extensionName,
        element: event,
      });
      if (extension) {
        methods.push({
          params: { eventId, extension },
          method: 'addEventExtension',
        });
      }
    }
  }

  // one method for every tournament when they all hold the same value; otherwise each tournament that holds a
  // value replays its own, so no tournament receives another's value
  const [{ extension: firstExtension }] = tournamentExtensions;
  const shared =
    firstExtension &&
    tournamentExtensions.every(({ extension }) => JSON.stringify(extension) === JSON.stringify(firstExtension));
  const tournamentMethods: QueueMethod[] = shared
    ? [{ params: { extension: firstExtension, discover: true }, method: 'addExtension' }]
    : tournamentExtensions.flatMap(({ tournamentId, extension }): QueueMethod[] =>
        extension ? [{ params: { extension, discover: true, tournamentId }, method: 'addExtension' }] : [],
      );

  methods.unshift(...tournamentMethods);

  return { methods };
}

// the value the tournament holds: in NATIVE writeMode the promoted value lives first-class with no extension mirror,
// so the extension shape is synthesized to emit the replay method in every writeMode; the first-class value is the
// current one, so it wins over a legacy extension left on the record
function currentExtension({
  tournamentRecord,
  extensionName,
  firstClass,
}: {
  tournamentRecord: TournamentRecords[string];
  extensionName: string;
  firstClass?: GetExtensionUpdateArgs['firstClass'];
}): Extension | undefined {
  const firstClassValue =
    firstClass &&
    (tournamentRecord as typeof tournamentRecord & Record<string, Record<string, unknown> | undefined>)?.[
      firstClass.groupAttribute
    ]?.[firstClass.leafAttribute];
  if (firstClassValue !== undefined) return { name: extensionName, value: firstClassValue };
  return findExtension({ element: tournamentRecord, name: extensionName }).extension;
}
