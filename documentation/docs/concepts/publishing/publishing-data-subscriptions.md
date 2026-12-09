---
title: Data and Subscriptions
---

## Data Preparation for Publishing

Publishing methods prepare optimized data payloads for public display.

### Event Data Payload

```ts
const { eventData } = engine.publishEvent({
  eventId,
  returnEventData: true, // without it (and with no PUBLISH_EVENT subscriber) eventData is not built
  eventDataParams: {
    allParticipantResults: true, // Calculate results for tallied structures that store none
    refreshResults: true, // Recalculate those results for this projection
    participantsProfile: {
      withISO2: true, // Include country codes
      withIOC: true,
    },
  },
});

// eventData structure optimized for visualization:
// - eventInfo: Event metadata
// - drawsData: Array of draws with structures, each structure's matchUps organized by round (roundMatchUps)
// - venuesData: Venue and court information
// - tournamentInfo: Tournament metadata
expect(Object.keys(eventData).sort()).toEqual(['drawsData', 'eventInfo', 'tournamentInfo', 'venuesData']);
```

`eventData` is built only when it is asked for (`returnEventData: true`) or when a `PUBLISH_EVENT` subscriber will
receive it; otherwise `publishEvent` returns no `eventData`.

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

:::important
**Event Data Parameters Are Not Persisted**

The `eventDataParams` passed to `publishEvent()` are used to generate the `eventData` payload **for that specific call only**. These parameters are **NOT stored** in the publish state timeItem.

**Client applications must pass their own query parameters:**

```ts
// Server-side publishing (generates payload for subscriptions)
engine.publishEvent({
  eventId,
  eventDataParams: { participantsProfile: { withISO2: true } },
});

// Client application querying published data (participants are returned beside eventData)
const { eventData, participants } = engine.getEventData({
  eventId,
  usePublishState: true, // Respects what's published
  participantsProfile: { withISO2: true }, // Must specify params again
});
```

The publish state timeItem controls **filtering** (which draws, structures, rounds are visible) but does not store query customization parameters. Each client application specifies its own data requirements when querying.
:::

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent), [getEventData](/docs/governors/query-governor#geteventdata)

### Prepared Payload Structure

```typescript
{
  eventData: {
    eventInfo: {
      eventId: string;
      eventName: string;
      // ... event metadata
    };
    drawsData: {
      drawId: string;
      drawName: string;
      structures: {
        structureId: string;
        structureName: string;
        roundMatchUps: { [roundNumber: number]: HydratedMatchUp[] };
      }[];
    }[];
    venuesData: Venue[];
    tournamentInfo: TournamentInfo;
  };
  participants?: HydratedParticipant[]; // getEventData only, beside eventData
}
```

## Subscriptions and Notifications

Publishing actions trigger **subscription notifications** enabling real-time updates to public-facing systems.

### Publishing Topics

A subscriber receives an **array** of payloads: every notice of its topic raised by the mutation.

```ts
import { globalState, topicConstants } from 'competition-factory';

// your application's own display updates
declare function updatePublicSite(eventData: object): void;
declare function removeFromPublicSite(eventId: string): void;
declare function updateSeedingDisplay(eventId: string, drawIds: string[]): void;
declare function removeSeedingDisplay(eventId: string): void;
declare function updateScheduleDisplay(scheduledDates: string[]): void;
declare function removeScheduleDisplay(): void;

const subscriptions = {
  [topicConstants.PUBLISH_EVENT]: (payloads) => {
    // Event published - update public website
    payloads.forEach(({ eventData, eventId }) => updatePublicSite(eventData));
  },

  [topicConstants.UNPUBLISH_EVENT]: (payloads) => {
    // Event unpublished - remove from public website
    payloads.forEach(({ eventId }) => removeFromPublicSite(eventId));
  },

  [topicConstants.PUBLISH_EVENT_SEEDING]: (payloads) => {
    // Seeding published - { tournamentId, eventId, drawIds }: read the seeding with usePublishState
    payloads.forEach(({ eventId, drawIds }) => updateSeedingDisplay(eventId, drawIds));
  },

  [topicConstants.UNPUBLISH_EVENT_SEEDING]: (payloads) => {
    // Seeding unpublished - remove seeding information
    payloads.forEach(({ eventId }) => removeSeedingDisplay(eventId));
  },

  [topicConstants.PUBLISH_ORDER_OF_PLAY]: (payloads) => {
    // Order of Play published - { tournamentId, scheduledDates, dateEmbargoes, eventIds }
    payloads.forEach(({ scheduledDates }) => updateScheduleDisplay(scheduledDates));
  },

  [topicConstants.UNPUBLISH_ORDER_OF_PLAY]: () => {
    // Order of Play unpublished - remove schedules
    removeScheduleDisplay();
  },
};

globalState.setSubscriptions({ subscriptions });

engine.publishEvent({ eventId }); // PUBLISH_EVENT: its payload carries eventData
```

The order-of-play payload names the published dates, not the matchUps: a subscriber reads the schedule with
`competitionScheduleMatchUps({ usePublishState: true })`.

### Integration Patterns

**Push to Public Website**:

```ts
import { globalState, topicConstants } from 'competition-factory';

globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.PUBLISH_EVENT]: async (payloads) => {
      for (const { eventData } of payloads) {
        await fetch('https://public-site.com/api/events', {
          method: 'POST',
          body: JSON.stringify(eventData),
        });
      }
    },
  },
});
```

**Database Synchronization**:

```ts
import { globalState, topicConstants } from 'competition-factory';

declare const database: { updatePublishedSchedule(scheduledDates: string[]): Promise<void> };

globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.PUBLISH_ORDER_OF_PLAY]: async (payloads) => {
      for (const { scheduledDates } of payloads) await database.updatePublishedSchedule(scheduledDates);
    },
  },
});
```

**Cache Invalidation**:

```ts
import { globalState, topicConstants } from 'competition-factory';

declare const cache: { invalidate(key: string): void };

globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.UNPUBLISH_EVENT]: (payloads) => {
      payloads.forEach(({ eventId }) => cache.invalidate(`event:${eventId}`));
    },
  },
});
```

### Subscription Error Handling

Handle subscription failures gracefully:

```ts
import { globalState, topicConstants } from 'competition-factory';

declare function updatePublicSite(eventData: object): Promise<void>;
declare const logger: { error(message: string, error: unknown): void };

globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.PUBLISH_EVENT]: async (payloads) => {
      for (const { eventData } of payloads) {
        try {
          await updatePublicSite(eventData);
        } catch (error) {
          logger.error('Failed to update public site', error);
          // Queue for retry or alert administrators
        }
      }
    },
  },
});
```

Participant-result flags do not calculate elimination standings. Round-robin results refresh group
by group; AD_HOC and LUCKY structures are also eligible. Stored placements can lack tallies, so use
`refreshResults` when fresh eligible results are required. Reports remain structure-local, including
in draws with qualifying/playoff structures. See the [query contract](../../governors/query-governor.md#participant-results-and-refresh).
