---
title: Publishing Governor
---

:::warning Publishing predicates moved to tools in 8.0.0

`isEmbargoed` and `getRoundVisibilityState` take positional arguments, so they left the publishing governor (and
`queryGovernor`) in 8.0.0. Call `tools.publishing.isEmbargoed(detail, asOf)` and
`tools.publishing.getRoundVisibilityState(structureDetail, matchUps, asOf)`; an engine call to either returns
`ERR_METHOD_REMOVED`. See [publishingGovernor](/docs/migration-8.0.0#publishinggovernor).

:::

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`isVisiblyPublished`](/docs/implementation/records/isVisiblyPublished). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0).

:::

The **Publishing Governor** provides methods for controlling the public visibility of tournament information through publish state management. These methods work in conjunction with [Time Items](../concepts/timeItems.md) to track what's published and when.

```ts
import { publishingGovernor } from 'competition-factory';
```

:::tip
See **[Publishing Concepts](../concepts/publishing/publishing-overview.md)** for comprehensive coverage of publishing workflows, rationale, and best practices.
:::

## getPublishState

Returns publishing details for tournament, event(s), and/or draws, enabling queries about current publish state before making changes. See examples: [Queryable Publish State](../concepts/publishing/publishing-overview.md#queryable-publish-state), [Queryable Publish State](../concepts/publishing/publishing-overview.md#queryable-publish-state).

### Return All Publish State

```ts
const { publishState } = engine.getPublishState();

// Tournament-level state
// (a component that has never been published has no entry)
const participantsPublished = publishState.tournament.participants?.published;
const orderOfPlayPublished = publishState.tournament.orderOfPlay?.published;

// Event-level state (accessed by eventId)
const eventState = publishState[eventId].status;
const {
  published, // boolean - is event published?
  publishedDrawIds, // array of published draw IDs
  drawDetails, // granular stage/structure details
} = eventState;
```

### Query Another Status Key

Every read is taken from one publish status key, `PUBLIC` unless `status` names another. See
[Status Keys](../concepts/publishing/publishing-status-keys.md).

```ts
const { publishState } = engine.getPublishState({ status: 'INTERNAL' });
```

### Query Specific Event

```ts
const { publishState } = engine.getPublishState({ eventId });
const eventPublished = publishState.status.published;
const publishedDraws = publishState.status.publishedDrawIds;
```

### Query Specific Draw

```ts
const { publishState } = engine.getPublishState({ drawId });
const drawPublished = publishState.status.published;

// When only specific stages or structures are published
const drawPublishDetail = publishState.status.drawDetail;
// Example structure: { stages: ['MAIN'], structures: { [structureId]: { roundLimit: 2 } } }
```

### Embargo Status

When embargoes are present, the return includes an `embargoes` array summarizing all active and expired embargoes across the tournament:

```ts
const { publishState } = engine.getPublishState();

// publishState.embargoes is present when any embargoes exist
publishState.embargoes?.forEach(({ type, id, embargo, embargoActive }) => {
  console.log(`${type} ${id ?? ''}: ${embargo} (active: ${embargoActive})`);
});
```

Each entry in the `embargoes` array:

| Field           | Type    | Description                                                                                                                                                                                                                 |
| --------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`          | string  | `'draw'`, `'stage'`, `'structure'`, `'scheduledRound'`, `'information'`, `'orderOfPlay'`, `'orderOfPlayDate'`, or `'participants'`                                                                                          |
| `id`            | string? | `drawId` (`draw`), `drawId:stage` (`stage`), `structureId` (`structure`), `structureId:round<roundNumber>` (`scheduledRound`), or the date (`orderOfPlayDate`). Absent for `information`, `orderOfPlay` and `participants`. |
| `embargo`       | string  | ISO 8601 timestamp                                                                                                                                                                                                          |
| `embargoActive` | boolean | `true` if the embargo is still in the future                                                                                                                                                                                |

:::note
`getPublishState` intentionally **ignores** embargo timestamps when determining publish status. This is for admin/reporting use — embargoed elements appear as "published" so admin UIs can display their configuration correctly. See [Embargo: Admin vs Public Behavior](../concepts/publishing/publishing-embargo.md#admin-vs-public-behavior) for details.
:::

**Use Cases**:

- Verify current state before publishing
- Display publish status in admin UI
- Determine if re-publishing is needed
- Query embargo status and expiry times
- Build admin dashboards showing upcoming embargo releases

**See**: [Embargo](../concepts/publishing/publishing-embargo.md) for comprehensive embargo documentation.

---

## bulkUpdatePublishedEventIds

A query, despite its name: it changes nothing. Given outcomes that name an `eventId` and a `drawId`, returns which of those events have at least one of the named draws published.

```ts
const { publishedEventIds, eventIdPublishedDrawIdsMap } = engine.bulkUpdatePublishedEventIds({
  tournamentRecord, // required
  outcomes: [{ eventId, drawId }], // required - outcomes missing either eventId or drawId are ignored
});
```

**Returns:**

```ts
{
  publishedEventIds: string[]; // events with at least one named draw published
  eventIdPublishedDrawIdsMap: { [eventId: string]: string[] }; // every drawId the outcomes name, per eventId
}
```

**Purpose:** Determine which of the events a batch of outcomes touches are published for those outcomes' draws.

**Use Case:** After bulk scoring at end of day, identify and republish only the affected published events rather than all events.

```ts
const { publishedEventIds } = engine.bulkUpdatePublishedEventIds({ tournamentRecord, outcomes: [{ eventId, drawId }] });
publishedEventIds.forEach((eventId) => {
  engine.publishEvent({ eventId });
});
```

---

## getAllEventData

Returns comprehensive data for all events in a tournament, formatted for public display.

```ts
const { allEventData } = engine.getAllEventData({
  tournamentRecord, // required
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional - privacy policies to apply
});
const { eventsData, tournamentInfo, venuesData } = allEventData;

// eventsData structure: each entry is the event's eventInfo, with drawsData and publish added
eventsData.forEach((event) => {
  console.log(event.eventName); // Event details
  console.log(event.publish); // Event publish status
  event.drawsData.forEach((draw) => {
    console.log(draw.drawInfo);
    console.log(draw.matchUps); // Categorized matchUps
  });
});
```

**Returns:**

```ts
{
  allEventData: {
    eventsData: Array<
      EventInfo & {
        drawsData: Array<{
          drawInfo: { drawId; drawName; matchUpFormat; updatedAt };
          matchUps: {
            abandonedMatchUps: MatchUp[];
            completedMatchUps: MatchUp[];
            upcomingMatchUps: MatchUp[];
            pendingMatchUps: MatchUp[];
          };
        }>;
        publish?: EventPublishStatus;
      }
    >;
    tournamentInfo: TournamentInfo;
    venuesData: Venue[];
  };
}
```

**Purpose:** Get complete tournament data formatted for public websites, scoreboards, or apps.

---

## getCourtInfo

Returns the public attributes of a specific court. Availability and bookings are never included.

```ts
const { courtInfo } = engine.getCourtInfo({
  courtId, // required
  tournamentRecord, // required
});

console.log(courtInfo.courtName);
console.log(courtInfo.surfaceCategory);
```

**Returns:**

```ts
{
  courtInfo: {
    courtId: string;
    courtName?: string;
    altitude?: number;
    courtDimensions?: string;
    latitude?: string;
    longitude?: string;
    surfaceCategory?: SurfaceCategoryUnion;
    surfaceType?: string;
    surfacedDate?: Date | string;
    pace?: string;
    notes?: string;
  };
}
```

**Purpose:** Get complete court details for scheduling interfaces or public venue information.

---

## getDrawData

Returns comprehensive draw data including structures, matchUps, and participant assignments, formatted for display.

Every `matchUp` carries its progression links (`winnerMatchUpId`, and `loserMatchUpId` where a loser link leaves its structure), including in a draw that does not store them: they are derived onto a copy of the draw, and the record is not changed.

```ts
const { drawInfo, structures } = engine.getDrawData({
  drawDefinition, // required
  tournamentRecord, // required
  event, // required when usePublishState is true (or pass eventPublishState)
  usePublishState: true, // optional boolean - respect publish state
  includePositionAssignments: true, // optional boolean - include draw positions
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional - privacy policies
  inContext: true, // optional boolean, defaults to true - add context to matchUps
});
```

**Returns:**

```ts
{
  drawInfo: {
    drawId: string;
    drawName: string;
    drawType: string;
    // ... other draw properties
  }
  structures: Array<{
    structureId: string;
    structureName: string;
    matchUps: MatchUp[];
    roundMatchUps: { [roundNumber: string]: MatchUp[] };
    positionAssignments?: PositionAssignment[];
    // ... other structure data
  }>;
  success: boolean;
}
```

**Purpose:** Primary method for getting formatted draw data for display in brackets, schedules, or results pages.

**When to Use:**

- Building bracket displays
- Generating draw sheets
- Exporting draw data
- Public-facing draw views

**Notes:**

- Respects publish state when `usePublishState: true`
- Applies privacy policies to participant data
- Returns only published structures/rounds when appropriate
- Enforces [embargo](../concepts/publishing/publishing-embargo.md) timestamps — embargoed structures are filtered out until the embargo passes
- Used internally by `getEventData`

---

## getEventData

Returns comprehensive event data including all draws, participants, and matchUps, formatted for public display.

```ts
const { eventData, participants } = engine.getEventData({
  eventId, // required (or event object)
  tournamentRecord, // required
  usePublishState: true, // optional boolean - respect publish state
  hydrateParticipants: true, // optional boolean - add full participant details
  includePositionAssignments: true, // optional boolean - include draw positions
  participantsProfile: { withISO2: true }, // optional - control participant data included
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional - privacy policies
  contextProfile: { withCompetitiveness: true }, // optional - control matchUp context
  allParticipantResults: true, // optional boolean - include all results
});
```

**Returns:**

```ts
{
  eventData: {
    eventInfo: EventInfo;
    drawsData: Array<{
      drawInfo: DrawInfo;
      structures: Structure[];
    }>;
    tournamentInfo?: TournamentInfo;
    venuesData?: Venue[];
  };
  participants?: HydratedParticipant[];
  success: boolean;
}
```

**Purpose:** Primary method for generating complete event data payloads for websites, apps, and scoreboards.

**Use Cases:**

- Publishing event data to public APIs
- Generating event pages
- Creating scoreboard displays
- Exporting event data

**Publish State Integration:**

- When `usePublishState: true`, only returns published draws/structures
- Respects round limits and stage restrictions
- Enforces [embargo](../concepts/publishing/publishing-embargo.md) timestamps at draw, stage, and structure levels — embargoed content is hidden until the embargo passes
- Applies privacy policies

**Notes:**

- Most commonly used method for public data generation
- Automatically called by `publishEvent` to generate payload
- Respects all display and privacy extensions
- Returns hydrated participants with complete details when requested

---

## getEventPublishStatus

Returns the publish status object recorded for an event. The status object itself is returned, not wrapped in a
key; nothing (`undefined`) when the event has never been published.

```ts
engine.publishEvent({ eventId });
const eventPublishStatus = engine.getEventPublishStatus({
  eventId, // required
  status: 'PUBLIC', // optional - defaults to PUBLIC
});

const drawDetail = eventPublishStatus?.drawDetails?.[drawId];
console.log(drawDetail?.publishingDetail?.published); // boolean - whether the draw is published
console.log(drawDetail?.stageDetails); // per-stage details, if any
console.log(drawDetail?.structureDetails); // per-structure details, if any
```

**Returns:**

```ts
{
  drawDetails?: {
    [drawId: string]: {
      publishingDetail: { published?: boolean; embargo?: string };
      stageDetails?: { [stage: string]: { published?: boolean; embargo?: string } };
      structureDetails?: {
        [structureId: string]: {
          published?: boolean;
          embargo?: string;
          roundLimit?: number;
          scheduledRounds?: { [roundNumber: number]: { published?: boolean; embargo?: string } };
        };
      };
    };
  };
}
```

**Purpose:** Query precise publish state for an event to determine what's visible.

---

## getRoundVisibilityState

On `tools.publishing` in 8.0.0 (positional arguments; the publishing governor and the engines no longer carry it).
Computes per-round visibility state (hidden / embargoed) for a draw structure. Used by clients to determine which rounds should be visually hidden (beyond `roundLimit`) or marked as embargoed when rendering a draw.

```ts
const { publishState } = engine.getPublishState({ event });
const structureDetail = publishState?.status?.drawDetails?.[drawId]?.structureDetails?.[structureId];

const roundVisibility = tools.publishing.getRoundVisibilityState(
  structureDetail,
  matchUps, // array of matchUp objects — only roundNumber is read
  new Date(), // asOf: the instant to judge embargoes against, a Date or ISO string
);

// roundVisibility is Record<number, { hidden?: boolean; embargoed?: boolean }> | undefined
if (roundVisibility) {
  for (const [roundNumber, state] of Object.entries(roundVisibility)) {
    if (state.hidden) console.log(`Round ${roundNumber} is beyond roundLimit`);
    if (state.embargoed) console.log(`Round ${roundNumber} has active schedule embargo`);
  }
}
```

**Parameters:**

| Parameter         | Type                         | Description                                                                                                       |
| ----------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `structureDetail` | `PublishingDetail`           | Structure-level publishing detail from `getPublishState()`. Contains optional `roundLimit` and `scheduledRounds`. |
| `matchUps`        | `{ roundNumber?: number }[]` | Array of matchUp objects for the structure. Only `roundNumber` is read to determine the maximum round.            |
| `asOf`            | `Date \| string`             | Required. The instant to judge a round's schedule embargo against, e.g. `tools.competitionNow()`.                 |

**Returns:**

```ts
type Returns = Record<number, RoundVisibility> | undefined;

interface RoundVisibility {
  hidden?: boolean; // true when roundNumber > roundLimit
  embargoed?: boolean; // true when scheduledRound has active embargo
}
```

Returns `undefined` when no rounds have visibility restrictions (no roundLimit set and no active embargoes).

:::note
A round can be both `hidden` and `embargoed` simultaneously — for example, when a round is beyond the roundLimit and also has a schedule embargo.
:::

**Purpose:**

- Render draw structures with correct round visibility in admin/public views
- Determine which rounds to grey out, hide, or mark with embargo indicators
- Drive UI indicators for schedule embargo status per round

**See**: [Publishing Events](../concepts/publishing/publishing-events.md) for `roundLimit` usage, [Embargo](../concepts/publishing/publishing-embargo.md) for embargo concepts.

:::warning `asOf` is required (8.0.0)
When `asOf` is missing or unreadable, every round with an embargo in `scheduledRounds` is marked `embargoed`, as
though its embargo were still in force; rounds without one are unaffected, and `roundLimit` applies as usual. It never
throws. In 7.x it fell back to the competition clock.
:::

---

## getTournamentPublishStatus

Returns publish status for tournament-level items (participants, order of play). The status object itself is
returned, not wrapped in a key; an empty object (`{}`) when nothing has been published.

```ts
const publishStatus = engine.getTournamentPublishStatus({
  status: 'PUBLIC', // optional - defaults to PUBLIC
});

console.log(publishStatus.participants?.published); // boolean
console.log(publishStatus.participants?.embargo); // ISO timestamp, if embargoed
console.log(publishStatus.orderOfPlay?.published); // boolean
```

**Returns:**

```ts
{
  participants?: {
    published: boolean;
    embargo?: string;
    columns?: object;
  };
  orderOfPlay?: {
    published: boolean;
    scheduledDates?: string[];
    eventIds?: string[];
    embargo?: string;
    dateEmbargoes?: { [date: string]: string };
  };
  language?: string;
}
```

**Purpose:** Check if tournament-wide items like participants and order of play are published.

---

## isEmbargoed

On `tools.publishing` in 8.0.0 (positional arguments; the publishing governor and the engines no longer carry it).
Returns `true` if a publishing detail has an active embargo — i.e., the `embargo` field is a valid ISO date string
after `asOf`.

```ts
import { tools } from 'competition-factory';

const { publishState } = engine.getPublishState({ event });
const drawDetail = publishState?.status?.drawDetails?.[drawId]?.publishingDetail;

const asOf = new Date(); // the instant to judge the embargo against
if (tools.publishing.isEmbargoed(drawDetail, asOf)) {
  console.log('Draw is under embargo until', drawDetail.embargo);
}

// Also works with scheduled round details
const roundDetail = publishState?.status?.drawDetails?.[drawId]?.structureDetails?.[structureId]?.scheduledRounds?.[1]; // round 1

if (tools.publishing.isEmbargoed(roundDetail, asOf)) {
  console.log('Round schedule is embargoed');
}
```

**Parameters:**

| Parameter | Type                            | Description                                                                        |
| --------- | ------------------------------- | ---------------------------------------------------------------------------------- |
| `detail`  | `PublishingDetail \| undefined` | Any publishing detail object that may contain an `embargo` field.                  |
| `asOf`    | `Date \| string`                | Required. The instant to judge the embargo against, e.g. `tools.competitionNow()`. |

**Returns:** `boolean` — `true` when `detail.embargo` is a valid ISO date string after `asOf`.

:::note
With a readable `asOf`, returns `false` for `undefined`, missing `embargo` field, or expired/invalid embargo dates. Validates ISO format before comparing.
:::

:::warning `asOf` is required (8.0.0)
When `asOf` is missing or unreadable (`undefined`, an invalid `Date`, a string that is not an ISO date) the check
withholds where an embargo exists: a detail with an embargo returns `true`, as though the embargo were still in force,
and a detail without one returns `false`. So `isVisiblyPublished` is `false` for an embargoed detail and `true` for a
published one without an embargo. It never throws. In 7.x it fell back to the competition clock.
:::

---

## isVisiblyPublished

Use `tools.publishing.isVisiblyPublished(detail, asOf)` with an explicit read instant. `asOf` is required: when it is
missing or unreadable the check withholds where an embargo exists, returning `false` for an embargoed detail and `true`
for a published one without an embargo; it never throws. See
[the migration reference](/docs/implementation/records/isVisiblyPublished).

## getVenueData

Returns formatted venue data for public display.

```ts
const { venueData } = engine.getVenueData({
  venueId, // required
  tournamentRecord, // required
});

console.log(venueData.venueName);
console.log(venueData.courtsInfo); // Array of courtInfo objects (see getCourtInfo)
```

**Returns:**

```ts
{
  venueData: {
    venueId: string;
    venueName?: string;
    venueAbbreviation?: string;
    courtsInfo: CourtInfo[]; // as returned by getCourtInfo
  };
}
```

**Purpose:** Get complete venue information for public display, maps, or venue guides.

---

## publishEvent

Publishes event draws and structures with fine-grained control over visibility. Generates optimized `eventData` payload and triggers `PUBLISH_EVENT` subscription notifications. See examples in [Publishing All Draws](../concepts/publishing/publishing-events.md#publishing-all-draws).

**Key Features**:

- Publishes entire events or specific draws (flights)
- Stage-level control (MAIN, QUALIFYING, CONSOLATION)
- Structure and round-level granularity
- Embargo support for scheduled publication
- Privacy policy application
- Subscription notification with prepared payload

`engine.publishEvent(params)` returns `{ success, eventData }`; its parameters:

```ts
{
  eventId: string; // required — event to publish (resolved by engine)

  // Draw selection (choose one approach)
  drawIdsToAdd?: string[]; // publish specific draws
  drawIdsToRemove?: string[]; // unpublish specific draws
  drawIds?: string[]; // publish only these draws (alternative to add/remove)
  drawDetails?: { [drawId: string]: DrawPublishingDetails }; // granular per-draw control (see below)

  // Data preparation
  includePositionAssignments?: boolean; // include positionAssignments in eventData
  eventDataParams?: Partial<GetEventDataArgs>; // params for getEventData (not persisted in publish state)
  policyDefinitions?: PolicyDefinitions; // privacy policies to apply
  returnEventData?: boolean; // return eventData even without PUBLISH_EVENT subscription

  // State management
  removePriorValues?: boolean; // clear previous timeItems
  status?: string; // publish status key, defaults to 'PUBLIC'
}
```

### Publishing Patterns

#### Publish All Draws in Event

```ts
engine.publishEvent({ eventId });
```

#### Publish Specific Draws (Flights)

```ts
// Shorthand
engine.publishEvent({
  eventId,
  drawIdsToAdd: [drawId], // e.g. the event's flights, by drawId
});

// Remove draws from publication
engine.publishEvent({
  eventId,
  drawIdsToRemove: [drawId],
});
```

#### Publish by Stage

```ts
import { drawDefinitionConstants } from 'competition-factory';

engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      stagesToAdd: [drawDefinitionConstants.QUALIFYING],
      publishingDetail: { published: true },
    },
  },
});
```

#### Round-by-Round Publishing

```ts
// Publish only first round of a structure
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: {
          roundLimit: 1,
          published: true,
        },
      },
    },
  },
});

// Expand to include more rounds
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: {
          roundLimit: 3, // Now shows rounds 1-3
          published: true,
        },
      },
    },
  },
});
```

#### Scheduled Rounds (Per-Round Schedule Control)

Use `scheduledRounds` within `structureDetails` for fine-grained control over which rounds' matchUps appear in the schedule. This is separate from `roundLimit` bracket filtering (which only applies to AD_HOC draws).

```ts
// Embargo round 2 schedule, explicitly hide round 3; round 1 unlisted → passes through
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: {
          published: true,
          roundLimit: 3, // bracket ceiling (AD_HOC only)
          scheduledRounds: {
            2: { published: true, embargo: '2024-06-16T08:00:00Z' },
            3: { published: false },
            // round 1 not listed → passes through normally
          },
        },
      },
    },
  },
});
```

**Behavior:**

- `roundLimit` always acts as a ceiling for the schedule (all draw types)
- `scheduledRounds` is an **override map** — only rounds with an explicit entry are affected; unlisted rounds pass through normally
- `{ published: false }` explicitly hides the round (matchUps removed from results)
- `{ published: true, embargo: FUTURE }` returns the matchUp **without schedule data** (schedule stripped) until the embargo passes
- When `scheduledRounds` is absent, all rounds up to `roundLimit` appear in the schedule

**Note:** `roundLimit` only filters the bracket (draw data) for AD_HOC draw types. For elimination draws, the bracket always shows all rounds.

#### Publishing with Embargo

Embargo allows content to be marked as published but **hidden from public queries** until a specified time. The embargo field accepts an ISO 8601 timestamp string. Embargoes can be applied at draw, stage, and structure levels.

```ts
const embargoTime = new Date('2024-06-15T10:00:00Z').toISOString();

// Draw-level embargo — entire draw hidden until embargo passes
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: {
        published: true,
        embargo: embargoTime,
      },
    },
  },
});

// Stage-level embargo — qualifying visible, main embargoed
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: { published: true },
      stageDetails: {
        QUALIFYING: { published: true },
        MAIN: { published: true, embargo: embargoTime },
      },
    },
  },
});

// Structure-level embargo — specific structure hidden
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: { published: true },
      structureDetails: {
        [structureId]: { published: true, embargo: embargoTime },
      },
    },
  },
});
```

Embargoed content is automatically visible once the system clock passes the embargo timestamp — no second mutation needed.

**Affected queries**: [`getEventData`](/docs/governors/query-governor#geteventdata), [`getDrawData`](#getdrawdata), [`competitionScheduleMatchUps`](/docs/governors/query-governor#competitionschedulematchups) (when `usePublishState: true`).

**Admin visibility**: [`getPublishState`](#getpublishstate) ignores embargoes and reports full publish configuration including embargo metadata.

**See**: [Embargo](../concepts/publishing/publishing-embargo.md) for comprehensive embargo documentation including workflows and admin vs public behavior.

#### Publishing with Privacy Policies

```ts
import { policyConstants } from 'competition-factory';

const privacyPolicy = {
  participant: {
    contacts: false,
    addresses: false,
    individualParticipants: {
      contacts: false,
      addresses: false,
    },
  },
};

const { eventData } = engine.publishEvent({
  eventId,
  policyDefinitions: {
    [policyConstants.POLICY_TYPE_PARTICIPANT]: privacyPolicy,
  },
});
```

#### Customizing Event Data Payload

:::important
Event data parameters are **not persisted** in publish state. Client applications must pass their own parameters when querying with `usePublishState: true`.
:::

```ts
// Server-side publishing
const { eventData } = engine.publishEvent({
  eventId,
  eventDataParams: {
    allParticipantResults: true,
    participantsProfile: {
      withISO2: true,
      withIOC: true,
    },
  },
});

// Client must pass same params when querying
const { eventData: clientData } = engine.getEventData({
  eventId,
  usePublishState: true,
  allParticipantResults: true,
  participantsProfile: { withISO2: true, withIOC: true },
});
```

**See**: [Publishing Concepts](../concepts/publishing/publishing-data-subscriptions.md) for details on eventData structure.

---

## publishEventSeeding

Publishes event seeding information separately from draw structures, enabling flexible control over when seeding becomes publicly visible. See examples: [Publishing Seeding](../concepts/publishing/publishing-seeding.md#publishing-seeding), [Publishing Seeding](../concepts/publishing/publishing-seeding.md#publishing-seeding), [Coordinated Event and Seeding Release](../concepts/publishing/publishing-workflows.md#coordinated-event-and-seeding-release).

**Why Separate Seeding Publication**:

- Prevent participants from knowing seeded positions before draws finalized
- Announce seeded players separately from draw structure
- Update seeding without re-publishing entire draw
- Different scales for different stages

```ts
engine.publishEventSeeding({
  eventId, // required

  // Scale selection
  seedingScaleNames: ['U18'], // optional - array of scale names, or a map of them, e.g. { MAIN: 'U18' }
  stageSeedingScaleNames: { MAIN: 'U18', QUALIFYING: 'U16' }, // optional - a scale name per stage

  // Draw selection
  drawIds: [drawId], // optional - publish specific draws only

  // State management
  removePriorValues: true, // optional boolean, defaults to true - clear previous timeItems
});
```

### publishEventSeeding Examples

#### Publish All Seeding

```ts
engine.publishEventSeeding({ eventId });
```

#### Publish Specific Scales

```ts
engine.publishEventSeeding({
  eventId,
  seedingScaleNames: ['U18', 'WTN'],
});
```

Each scale name is a SEEDING scale of the event's type. `getParticipants({ usePublishState: true, withSeeding: true })`
then returns the seed values of those scales. The names are stored as a map (a list is keyed by the names
themselves), so the names published by successive calls are all kept; `unPublishEventSeeding({ seedingScaleNames })`
removes them by name.

#### Different Scales per Stage

```ts
engine.publishEventSeeding({
  eventId,
  stageSeedingScaleNames: {
    MAIN: 'U18',
    QUALIFYING: 'U18Q',
  },
});
```

#### Publish Specific Flights

```ts
engine.publishEventSeeding({
  eventId,
  drawIds: ['flight1', 'flight2'],
});
```

---

## publishOrderOfPlay

Publishes scheduled matchUps (Order of Play), controlling visibility of which matches are scheduled for which courts and times. See examples in [Publishing Scheduled MatchUps](../concepts/publishing/publishing-order-of-play.md#publishing-scheduled-matchups).

**Why Order of Play Publishing**:

- Prepare schedules internally before announcing
- Make scheduling changes before public release
- Coordinate releases with media partners
- Publish each day's schedule separately

```ts
engine.publishOrderOfPlay({
  scheduledDates: ['2026-06-01', '2026-06-02'], // optional - array of dates to publish
  eventIds: [eventId], // optional - array of events to publish
  embargo: '2026-06-01T08:00:00Z', // optional - ISO 8601 timestamp; schedule hidden until this time
  dateEmbargoes: { '2026-06-02': '2026-06-01T20:00:00Z' }, // optional - each date hidden until its own time
  removePriorValues: true, // optional boolean - clear previous timeItems
});
```

### publishOrderOfPlay Examples

#### Publish All Scheduled MatchUps

```ts
engine.publishOrderOfPlay();
```

#### Publish Specific Dates

```ts
engine.publishOrderOfPlay({
  scheduledDates: ['2024-06-15', '2024-06-16'],
});
```

#### Publish Specific Events

```ts
engine.publishOrderOfPlay({
  eventIds: ['singles-main', 'doubles-main'],
});
```

#### Daily Publication

```ts
// Each morning, publish that day's schedule
const today = new Date().toISOString().split('T')[0];

engine.publishOrderOfPlay({
  scheduledDates: [today],
  removePriorValues: false, // Keep previous days published
});
```

#### publishOrderOfPlay with Embargo

```ts
// Schedule becomes visible after 6pm the evening before
engine.publishOrderOfPlay({
  scheduledDates: ['2024-06-15'],
  embargo: '2024-06-14T18:00:00Z',
});
```

When embargoed, [`competitionScheduleMatchUps`](/docs/governors/query-governor#competitionschedulematchups) with `usePublishState: true` returns empty `dateMatchUps` until the embargo passes.

#### publishOrderOfPlay with a Release Time per Date

```ts
// Every date is published; each one appears at 6pm the evening before it
engine.publishOrderOfPlay({
  dateEmbargoes: {
    '2024-06-15': '2024-06-14T18:00:00Z',
    '2024-06-16': '2024-06-15T18:00:00Z',
  },
});
```

A date whose embargo has not passed is withheld from `dateMatchUps`; the other dates stay visible. This works with or without `scheduledDates`. Unlike `scheduledDates` and `embargo`, an omitted `dateEmbargoes` **keeps the prior map**, so adding or removing a date cannot release another date early; pass `null` or `{}` to clear it. Keys must be `YYYY-MM-DD`; values follow the same rule as `embargo` (`INVALID_EMBARGO` without a timezone).

**See**: [Embargo](../concepts/publishing/publishing-embargo.md) for comprehensive embargo documentation.

#### Replace All Previous Publications

```ts
engine.publishOrderOfPlay({
  scheduledDates: ['2024-06-15'],
  eventIds: ['singles-main'],
  removePriorValues: true, // Clear all previous
});
```

**Query Published Schedules**:

```ts
const { dateMatchUps } = engine.competitionScheduleMatchUps({
  usePublishState: true, // Only returns published matchUps
});
```

**See**: [Query Governor - competitionScheduleMatchUps](/docs/governors/query-governor#competitionschedulematchups)

---

## publishParticipants

Publishes the tournament participant list, controlling when participant information becomes publicly visible. See examples: [Why Participant Publishing?](../concepts/publishing/publishing-participants.md#why-participant-publishing), [Why Participant Publishing?](../concepts/publishing/publishing-participants.md#why-participant-publishing).

**Why Participant Publishing**:

- Accept entries internally before announcing participant list
- Control when participant information becomes public
- Coordinate announcements with promotional campaigns
- Staged announcements (wildcards separate from direct acceptances)

```ts
engine.publishParticipants({
  embargo: '2026-05-25T09:00:00Z', // optional - ISO 8601 timestamp; participant list hidden until this time
  removePriorValues: true, // optional boolean - clear previous timeItems
});
```

### publishParticipants Examples

#### Publish Participants

```ts
engine.publishParticipants();
```

#### publishParticipants with Embargo

```ts
// Participant list visible after 9am on June 10th
engine.publishParticipants({
  embargo: '2024-06-10T09:00:00Z',
});
```

**See**: [Embargo](../concepts/publishing/publishing-embargo.md) for comprehensive embargo documentation.

#### Replace Previous Publication

```ts
engine.publishParticipants({
  removePriorValues: true,
});
```

---

## publishTournamentInfo

Publishes the tournament's **information** — the tournament itself — before anything inside it is public.

Every other publish needs something to exist first: an event needs a draw, the order of play needs a schedule,
the participant list needs entries. Publishing information is what makes a tournament public during its
registration phase: it counts toward the tournament's published state (so the tournament is listed), and
`getTournamentInfo({ usePublishState: true })` lists its events in `eventInfo` even though no event has a
published draw. Draws, entries and matchUps still require their own publish.

Publishing information **never opens registration**. The registration window is
`registrationProfile.entriesOpen` / `entriesClose`, which this does not read or change — a tournament can be
public for weeks before registration opens.

```ts
engine.publishTournamentInfo({
  eventIds: [eventId], // optional - scope the events listed; omitted lists every event, including events added later
  embargo: '2026-05-01T09:00:00Z', // optional ISO date string - announce on a date; withheld from listings until then
  removePriorValues: true, // optional boolean - clear previous timeItems
});
```

Unknown `eventIds` are refused with `EVENT_NOT_FOUND` and nothing is written. An `embargo` without a timezone
indicator, or otherwise invalid (an empty string included), is refused with `INVALID_EMBARGO` rather than ignored —
dropping it would publish immediately what was meant to be withheld. Omit `embargo` (or pass `null`) for none. Emits `PUBLISH_TOURNAMENT_INFO`.

### Embargo — announcing on a date

An `embargo` records the publish **now** and withholds the tournament from listings **until then**. The
published state is intent, so it flips the moment you call this; the clock is applied where the reading
happens, which means nothing has to run at midnight for the tournament to appear.

Read publication intent from the loaded tournament and use `getTournamentVisibleFrom` for its listing time:

```ts
engine.publishTournamentInfo({ embargo: '2027-01-15T09:00:00Z' });
const { publishState } = engine.getPublishState();
const published = publishState.tournament.status.published; // true immediately
engine.getTournamentVisibleFrom({ tournamentRecord }); // '2027-01-15T09:00:00Z'
```

`getTournamentVisibleFrom` returns `null` for "now", and that is the answer for nearly every tournament.
It is an instant **only** while an information embargo is pending AND information is the only reason the
tournament is published. An embargoed information page does not hide a tournament whose draw is already
out — that tournament was announced by the draw, and hiding it would remove something already public.
This is why visibility is a question for the factory rather than a predicate each reader assembles from
the publish flag and the embargo: from those two alone a reader cannot tell which reason applied.

The read model carries the same answer as `visible_from` on the tournament row, so a listing gates on
`published AND (visible_from IS NULL OR visible_from <= now())` — one clause, no roll-up arithmetic.

Draw, stage and order-of-play embargoes behave differently and are unchanged: they appear in
`publishState.embargoes` but are intent-only at tournament level, so a tournament whose order of play is
published-but-embargoed is still listed. Information is the exception because a listing before the embargo
lifts _is_ the announcement.

### publishTournamentInfo Examples

```ts
const [singlesEventId, doublesEventId] = tournamentRecord.events.map((event) => event.eventId);

// announce the tournament and list all of its events
engine.publishTournamentInfo();

// list only the events open for registration so far
engine.publishTournamentInfo({ eventIds: [singlesEventId, doublesEventId] });

// announce at 09:00 on 15 January — recorded now, listed then
engine.publishTournamentInfo({ embargo: '2027-01-15T09:00:00Z' });
```

A tournament activated from a sanctioning proposal whose registration was opened is created with its
information already published, scoped to the proposal's events.

---

## setEventDisplay

Sets display configuration for event data, controlling which attributes are visible for specific draws and dates. See examples: [Display Settings](../concepts/publishing/publishing-participants.md#display-settings).

```ts
engine.setEventDisplay({
  eventId, // required
  displaySettings: { draws: { default: { participantAttributes: { participantName: true } } } }, // required
  removePriorValues: true, // optional boolean - clear previous settings
});
```

**Purpose:** Fine-grained control over data visibility in published events, for privacy compliance and progressive disclosure.

---

## unPublishEvent

Removes event from public visibility. Triggers `UNPUBLISH_EVENT` subscription notification. See examples: [Unpublishing Events](../concepts/publishing/publishing-events.md#unpublishing-events).

```ts
engine.unPublishEvent({
  eventId, // required
  removePriorValues: true, // optional boolean, defaults to true
});
```

### unPublishEvent Examples

```ts
// Unpublish event (removes timeItems)
engine.unPublishEvent({ eventId });

// Unpublish without removing timeItems
engine.unPublishEvent({
  eventId,
  removePriorValues: false,
});
```

**Use Cases**:

- Draw corrections needed before re-publishing
- Event cancelled or postponed
- Major scheduling changes requiring republication
- Remove from public site while maintaining internal data

---

## unPublishEventSeeding

Removes seeding information from public visibility. See examples: [Unpublishing Seeding](../concepts/publishing/publishing-seeding.md#unpublishing-seeding).

```ts
engine.unPublishEventSeeding({
  eventId, // required
  stages: [MAIN], // optional - array of stages to unpublish
  removePriorValues: true, // optional boolean, defaults to true
});
```

### unPublishEventSeeding Examples

#### Unpublish All Seeding

```ts
engine.unPublishEventSeeding({ eventId });
```

#### Unpublish Specific Stages

```ts
import { drawDefinitionConstants } from 'competition-factory';

engine.unPublishEventSeeding({
  eventId,
  stages: [drawDefinitionConstants.MAIN, drawDefinitionConstants.QUALIFYING],
});
```

**Use Cases**:

- Seeding corrections needed
- Change seeding methodology
- Remove seeding before draw changes

---

## unPublishOrderOfPlay

Removes Order of Play from public visibility. See examples: [Unpublishing Order of Play](../concepts/publishing/publishing-order-of-play.md#unpublishing-order-of-play).

```ts
engine.unPublishOrderOfPlay({
  removePriorValues: true, // optional boolean, defaults to true
});
```

### unPublishOrderOfPlay Examples

```ts
// Unpublish all schedules
engine.unPublishOrderOfPlay();

// Keep timeItems
engine.unPublishOrderOfPlay({
  removePriorValues: false,
});
```

**Use Cases**:

- Major scheduling changes
- Venue changes affecting schedule
- Weather delays requiring reschedule
- Remove from public pending updates

---

## unPublishParticipants

Removes participant list from public visibility. See examples: [Unpublishing Participants](../concepts/publishing/publishing-participants.md#unpublishing-participants).

```ts
engine.unPublishParticipants({
  removePriorValues: true, // optional boolean, defaults to true
});
```

### unPublishParticipants Examples

```ts
// Unpublish participants
engine.unPublishParticipants();
```

---

## unPublishTournamentInfo

Withdraws the tournament's information publish. The tournament stays published while any other component —
an event with a published draw, the order of play, the participant list — is still published; when none is,
`UNPUBLISH_TOURNAMENT` is emitted alongside `UNPUBLISH_TOURNAMENT_INFO`.

```ts
engine.unPublishTournamentInfo({
  removePriorValues: true, // optional boolean, defaults to true
});
```

**Use Cases**:

- Entry deadline extended
- Major withdrawals requiring list update
- Corrections to participant information

---

## Integration Patterns

### Subscription-Based Publishing

```ts
import { topicConstants } from 'competition-factory';

const subscriptions = {
  [topicConstants.PUBLISH_EVENT]: async (payload) => {
    const { eventData, eventId } = payload;
    // Update public website
    await fetch('https://public-site.com/api/events', {
      method: 'POST',
      body: JSON.stringify(eventData),
    });
  },

  [topicConstants.PUBLISH_ORDER_OF_PLAY]: async (payload) => {
    const { dateMatchUps } = payload;
    // Update schedule displays
    await updateScheduleDisplay(dateMatchUps);
  },

  [topicConstants.UNPUBLISH_EVENT]: async (payload) => {
    const { eventId } = payload;
    // Remove from public site
    await removeFromPublicSite(eventId);
  },
};

engine.devContext({ subscriptions });
```

### Database Synchronization

<!-- docs-fences:partial — one member of the subscriptions object above; database and cache are the application's own -->

```ts
[topicConstants.PUBLISH_ORDER_OF_PLAY]: async (payload) => {
  const { dateMatchUps } = payload;
  await database.updatePublishedSchedule(dateMatchUps);
  cache.invalidate('schedules');
}
```

### Cache Management

<!-- docs-fences:partial — one member of the subscriptions object above; cache is the application's own -->

```ts
[topicConstants.UNPUBLISH_EVENT]: (payload) => {
  const { eventId } = payload;
  cache.invalidate(`event:${eventId}`);
  cache.invalidate('published-events-list');
}
```

---

## Related Documentation

- **[Publishing Concepts](../concepts/publishing/publishing-overview.md)** - Comprehensive workflows and best practices
- **[Embargo](../concepts/publishing/publishing-embargo.md)** - Time-based visibility control for published content
- **[Time Items](../concepts/timeItems.md)** - How publish state is stored
- **[Subscriptions](/docs/engines/subscriptions)** - Notification system
- **[Query Governor](/docs/governors/query-governor)** - Methods using publish state with embargo enforcement
- **[Policies](../concepts/policies.md)** - Privacy and display policies
