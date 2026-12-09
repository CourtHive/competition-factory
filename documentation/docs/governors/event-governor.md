---
title: Event Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`removeScaleValues`](/docs/implementation/records/removeScaleValues) and [`validateCategory`](/docs/implementation/validation/validateCategory). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0). [`categoryCanContain`](/docs/implementation/records/categoryCanContain) keeps its engine route; its full reference moved to the implementation reference as well.

:::

```ts
import { eventGovernor } from 'competition-factory';
```

:::info Also on tools

This eventGovernor query reads no tournament state, so it is also on `tools`, the same function, called with the same params object: `tools.entries.categoryCanContain`. See [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject).

:::

## addDrawDefinition

Adds a drawDefinition to an event in a tournamentRecord. Called after [generateDrawDefinition](/docs/governors/generation-governor#generatedrawdefinition). See examples: [Complete Example](../concepts/events/entries.mdx#complete-example), [Creating Draws from Flight Profiles](../concepts/events/flights.mdx#creating-draws-from-flight-profiles), [Complete Example](../concepts/events/flights.mdx#complete-example).

A draw whose entries exceed a matched sanction's `maxWildcards` (`WILDCARD` entries) or `maxAlternates` (`ALTERNATE` entries) is refused before anything is stored, with `{ error: NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS, context: { entryStatus, stage, limit, count, participantIds } }`, where `participantIds` are the entries beyond the limit. Unsanctioned events and events the constraints do not match are unaffected; `AD_HOC` draws are not exempt.

When more than one of the constraints' events matches the event, the first in their list applies. The limits are checked `WILDCARD` first, then `ALTERNATE`, and for each status stage by stage in the order the draw's entries first name the stage (`MAIN` when an entry states none); the refusal names the first limit exceeded, with `info` `'<entryStatus> entries exceed the sanctioned limit'`. A participant entered twice in one stage with the same status counts once. The check comes after the entries are validated against the flight and before the existing-`drawId` check (`DRAW_ID_EXISTS`).

A `drawDefinition` built outside the factory may not carry the progression links between its matchUps (`winnerMatchUpId`, `loserMatchUpId`). They are derived from its structures and links and stored with the draw, as `generateDrawDefinition` would have stored them. A draw with a malformed round link is stored as it was.

```ts
const { drawDefinition, error } = engine.generateDrawDefinition({ eventId, drawSize: 16, drawName: 'Second draw' });
if (!error) {
  const result = engine.addDrawDefinition({
    drawDefinition,
    eventId,
    modifyEventEntries: false, // optional - event.entries[{entryStatus}] are modified to match draw.entries[{entryStatus}]
    existingDrawCount: 1, // optional - number of draws that exist in the event, used to check that two clients don't attempt to add simultaneously; a mismatch is refused with INVALID_VALUES
    allowReplacement: false, // optional - defaults to false
    checkEntryStatus: false, // optional - defaults to false
    // flight: { flightNumber }, // optional - the flight the draw is generated from, for an integrity check
    force: false, // optional - permit replacing a draw that has scores present; otherwise refused with SCORES_PRESENT
    // constraintOverrides, // optional - override the sanctioned draw composition constraints
    suppressNotifications: false, // optional boolean
  });
}
```

---

## addEvent

Add an event object to a tournamentRecord. See examples in [Creating Events](../concepts/events/events-overview.mdx#creating-events), [Age Validation Examples](../concepts/events/entries.mdx#age-validation-examples), [Complete Example](../concepts/events/flights.mdx#complete-example), [Using Categories in Events](../concepts/events/categories.mdx#using-categories-in-events), [newTournamentRecord](../engines/engine-methods.md#newtournamentrecord), and 1 more.

```ts
engine.addEvent({
  event: { eventName: 'Boys 16 Singles', eventType: SINGLES_EVENT }, // required — event object (eventId auto-generated if absent)
  suppressNotifications: false, // optional boolean — suppress event/matchUp notices
});
```

The `event` object may include:

- `eventId` — optional, auto-generated UUID if not provided
- `eventName` — display name
- `eventType` — defaults to `SINGLES_EVENT`; use `TEAM_EVENT` for team competitions. Any value other than `SINGLES`,
  `DOUBLES`, `TEAM` or `HYBRID` is refused with `INVALID_EVENT_TYPE`, and nothing is written
- `tieFormat` — the TEAM event's tie format (validated); without one, a TEAM draw takes the default format when it is
  generated. A `tieFormatName` alone selects nothing and is refused with `INVALID_VALUES`: pass the `tieFormat` object
  (named ones are published by `@courthive/competition-catalogue`). For any other
  `eventType`, a `tieFormat`, `tieFormatName`, `tieFormatId` or `tieFormats` is refused with `INVALID_TIE_FORMAT`
- `startDate`, `endDate` — optional, default to tournament dates
- `category`, `gender`, `matchUpFormat` — optional event metadata

:::note
When called via the public engine API (not `internalUse`), `event.entries` and `event.drawDefinitions` must be empty or absent — they are rejected with `INVALID_VALUES`. Use `addEventEntries` and `addDrawDefinition` separately.
:::

---

## addFlight

Adds one flight to the event's flight profile, numbered after the highest existing flight, without changing the other
flights or their draws.

A participant who is already in another flight, or in a draw (every draw counts as a flight), is refused: the call
returns `EXISTING_FLIGHT` with `context.participantIds` and writes nothing. With `force: true` the flight is added and
the result carries a warning: `{ code: PARTICIPANT_IN_OTHER_FLIGHT, info: { participantIds } }` (`flightConstants`).

```ts
engine.addFlight({
  drawEntries: [], // optional - entries of the flight; each must be entered in the event
  drawName: 'Flight 2', // required
  eventId,
  drawId: 'flight-2-draw', // optional -- if scenario involves client and server side tournamentEngines, provide { drawId: UUID() }
  force: false, // optional -- add even when a participant is already in another flight or draw
  stage: MAIN, // optional
});
```

---

## assignSeedPositions

Assign **seedNumbers** to **participantIds** within a target draw structure.

- Provides the ability to assign seeding _after_ a structure has been generated
- To be used _before_ participants are positioned

**seedNumber** is unique while **seedValue** can be any string representation, e.g `"5-8"`

```ts
// a draw generated without positioning, then its first seed assigned
const { drawDefinition } = engine.generateDrawDefinition({ eventId, drawSize: 16, automated: false, seedsCount: 4 });
engine.addDrawDefinition({ drawDefinition, eventId });

engine.assignSeedPositions({
  assignments: [{ seedNumber: 1, seedValue: '1', participantId }],
  structureId: drawDefinition.structures[0].structureId,
  drawId: drawDefinition.drawId,
  eventId,

  useExistingSeedLimit: false, // optional; restrict ability to assign seedNumbers beyond established limit
});
```

---

## attachFlightProfile

Attaches a `flightProfile` to the `event` specified by `eventId`. A `flightProfile` is first generated with `generateFlightProfile()`.

```ts
// a new event with entries and no draws yet
const { event: newEvent } = engine.addEvent({ event: { eventName: 'Flighted Singles' } });
engine.addEventEntries({ eventId: newEvent.eventId, participantIds });

const { flightProfile } = engine.generateFlightProfile({ eventId: newEvent.eventId, flightsCount: 2 });
engine.attachFlightProfile({ flightProfile, eventId: newEvent.eventId });
```

---

## categoryCanContain

**Kept in 8.0.0.** This route stays on the governor and the engine. The full reference has moved to [`categoryCanContain`](/docs/implementation/records/categoryCanContain).

## deleteDrawDefinitions

Remove `drawDefinitions` from an `event`. The deletion is announced as an `AUDIT` notice to subscribers of that topic; nothing is written to the tournamentRecord. It is recorded on the `event` only when `engine.saveDrawDeletions(true)` has been called (off by default) and no audit authority server is set: as a `drawDeletions` timeItem when `AUDIT` is subscribed, otherwise in the `drawDeletions` extension with `auditData`. If `autoPublish: true` (default behavior) then if a deleted draw was published then the `event` to which it belongs will be re-published. See examples: [Resolving Events from Draw IDs](../engines/engine-middleware.md#resolving-events-from-draw-ids).

```ts
engine.deleteDrawDefinitions({
  autoPublish: true, // optional - defaults to true.
  eventDataParams: {}, // optional - params to pass to `getEventData` for regeneration of remaining draws
  auditData: { reason: 'drawn in error' }, // object with attributes to be added to drawDeletions extension (only when saveDrawDeletions is on)
  drawIds: [drawId],
  eventId,
  force: true, // boolean - override error when scores present
});
```

---

## deleteEvents

```ts
engine.deleteEvents({ eventIds: [eventId] });
```

---

## deleteFlightAndFlightDraw

Removes flight from `event` flightProfile as well as associated `drawDefinition` (if generated). See examples: [Delete Individual Flight](../concepts/events/flights.mdx#delete-individual-flight).

```ts
engine.deleteFlightAndFlightDraw({
  autoPublish: true, // optional - defaults to true.
  auditData: { reason: 'drawn in error' }, // object with attributes to be added to drawDeletions extension (only when saveDrawDeletions is on)
  eventId,
  drawId,
  force: true, // boolean - override error when scores present
});
```

---

## deleteFlightProfileAndFlightDraws

Removes flightProfiles and all associated drawDefinitions from a specified event. See examples: [Delete Entire Flight Profile](../concepts/events/flights.mdx#delete-entire-flight-profile).

```ts
engine.deleteFlightProfileAndFlightDraws({
  auditData: { reason: 'drawn in error' }, // object with attributes to be added to drawDeletions extension (only when saveDrawDeletions is on)
  eventId,
  force: true, // boolean - override error when scores present
});
```

---

## getCategoryAgeDetails

Parses `ageCategoryCode` to determine min/max eligible birthdates and min/max age. Category age/birthdate boundaries can be specified using other attributes.
If attributes are combined will sanity check correspondence and return an array of any encountered errors.

```ts
const {
  consideredDate, // returns either supplied value or date when invoked
  combinedAge, // boolean indicating that ageMax and ageMin are combined values
  ageMaxDate,
  ageMinDate,
  ageMax,
  ageMin,
  errors,
} = engine.getCategoryAgeDetails({
  consideredDate: '2026-06-01', // optional - date string 'YYYY-MM-DD'; defaults to current date
  category: {
    ageCategoryCode: 'U18', // CODES code, e.g. 'U18', '18U', '18O', 'O18', '8O-U18', 'C50-70'
    categoryName: 'Boys 18 and under', // when no ageCategoryCode is provided, an attempt is made to find in categoryName
    // ageMaxDate, // latest/most recent date acceptable for eligibilty
    // ageMinDate, // earliest date acceptable for eligibility
    // ageMax, // maximum age acceptable for eligibility
    // ageMin, // minimum age acceptable for eligibility
  },
});
```

---

## generateEventsFromTieFormat

Generates multiple events from a tieFormat definition, typically for team competitions.

```ts
const tieFormat = {
  winCriteria: { valueGoal: 4 },
  collectionDefinitions: [
    { collectionId: 'doubles', collectionName: 'Doubles', matchUpType: DOUBLES, matchUpCount: 3, matchUpValue: 1 },
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 4, matchUpValue: 1 },
  ],
};

const { events } = engine.generateEventsFromTieFormat({
  tieFormat, // required - collectionDefinitions without a collectionId are given one
  addEntriesFromTeams: false, // optional - enter the members of the tournament's TEAM participants in each event, by gender
  entryStatus: DIRECT_ACCEPTANCE, // optional - the entryStatus of those entries (DOUBLES events take UNGROUPED); defaults to DIRECT_ACCEPTANCE
  // uuids, // optional - ids for the generated events
});
// one event per collectionDefinition; the events are returned, not stored
engine.addGeneratedEvents({ events });
```

**Purpose:** Automatically create event structure for team competitions from tieFormat.

A call without a `tieFormat` is refused (`INVALID_VALUES`): the factory holds no named formats, so `tieFormatName` is
not an input. Earlier releases built a named format from it. A catalogue format, as `resolveTieFormat(name)` from
`@courthive/competition-catalogue` returns it, is accepted as is: collectionIds it lacks are minted on a copy before it
is validated (`validateTieFormat` itself still requires them). The generated events carry no collectionIds, so `uuids`
feeds only the eventIds.

---

## getEligibleEvents

Which of a set of events a participant may enter: the bulk form of [`getParticipantEligibility`](#getparticipanteligibility). Events that cannot be evaluated are returned as `indeterminate`, never dropped. Full reference: [`getEligibleEvents`](/docs/implementation/records/getEligibleEvents).

```ts
const participant = participants[0];
const { events } = engine.getEvents();
const { eventEligibility } = engine.getEligibleEvents({ participant, events });
// eventEligibility: [{ eventId, eligible, indeterminate, rejectionReasons }]
```

## getEvent

Returns a single event object with optional context and drawDefinition.

```ts
const { event, drawDefinition } = engine.getEvent({
  eventId, // required
  drawId, // optional - also return specific drawDefinition
  context: { season: '2026' }, // optional - additional properties to add
});
```

While deep copy is enabled (the default) `event` and `drawDefinition` are deep copies: modifying them does not modify engine state, so make changes through engine methods, by id. With `setDeepCopy(false)` they are the live objects held in state.

---

## getEventProperties

Returns the scale values (seed, ranking, rating) of each participant entered in an event, and whether any entered
participant has one. Scale values are read for the event's eventType and its category's categoryName (or
ageCategoryCode).

```ts
const { entryScaleAttributes, hasSeededParticipants, hasRankedParticipants, hasRatedParticipants } =
  engine.getEventProperties({
    eventId, // required
  });
// entryScaleAttributes: [{ participantId, participantName, seed, ranking, rating }]
```

---

## getEventStructures

Returns all structures across all draws in an event.

```ts
const { structures } = engine.getEventStructures({ eventId });
```

---

## getEventTimeItem

Returns time items attached to an event.

```ts
const { timeItem } = engine.getEventTimeItem({
  eventId, // required
  itemType: 'RETRIEVAL.STATUS', // required - time item type
});
```

---

## getEvents

Returns all events from the tournament.

```ts
const { events } = engine.getEvents({ context: { season: '2026' } });
```

---

## getFlightProfile

Returns the event's flight profile (`event.flightProfile`, or the legacy extension), as a copy whose flights carry any draw already generated from them. See [getFlightProfile](/docs/governors/query-governor#getflightprofile) for the shape.

```ts
const { flightProfile } = engine.getFlightProfile({ eventId });
```

**Purpose:** Access flight configuration for events split into multiple draws.

---

## getParticipantEligibility

Whether a participant may enter an event — **asked, rather than attempted**.

```ts
const participant = participants[0];
const { eligible, indeterminate, rejectionReasons, undeterminedRestrictions } = engine.getParticipantEligibility({
  participant,
  event,
  tournamentRecord, // optional
});
```

The predicate itself is not new — `validateParticipantCategory` has evaluated age at both event ends, handled exact-DOB and calendar-year conventions, and expanded `ageCategoryCode` since it was written. It was reachable only through `addEventEntries`, so the one way to learn whether someone could enter was to try to enter them. A discovery surface evaluating one person against thousands of events cannot use a mutation.

Read-only: emits no notices and mutates nothing.

**`indeterminate` is not `eligible: false`.** The first says a rule could not be evaluated (an unknown `birthDate`, an unrecorded rating); the second says a rule was **breached**. Indeterminate applies only when nothing was actually breached — a participant both over the age limit and missing a rating is ineligible, full stop.

:::note

This does **not** change who gets entered. `addEventEntries` keeps its behaviour exactly: a participant whose `birthDate` is unknown is still filtered out of the entry list there, while here the same participant reports `indeterminate`. "We cannot tell" is correctly a refusal when writing an entry and correctly not a refusal when answering a question.

:::

`undeterminedRestrictions` carries `entryRestrictions` the record cannot settle — residency, membership, clearance — so a consumer can say "this event is closed to your section, check with the organiser" instead of a flat no or a misleading yes. See [Entry Eligibility](../concepts/events/entry-eligibility.md).

---

## getScaledEntries

Returns event entries with their scale values (rankings, ratings).

```ts
const { scaledEntries } = engine.getScaledEntries({
  eventId, // required
  scaleAttributes: { scaleType: RANKING, eventType: SINGLES_EVENT, scaleName: 'U18' }, // optional
  stage: MAIN, // optional
});
```

---

## modifyEvent

```ts
engine.modifyEvent({
  eventUpdates: {
    // gender, // optional - must validate against current event entries, if any
    // eventType, // optional - must validate against current event entries, if any
    eventName: 'Open Singles', // optional
    startDate: '2026-06-02', // optional - must fall within tournament dates
    // category, // optional - must validate against current event entries, if any
    endDate: '2026-06-06', // optional - must fall within tournament dates
    // entryProfile, // optional - merged into event.entryProfile; null clears it (see below)
    // competitionFormat, // optional - sport rules for the event; null clears it
    // eventOtherIds, // optional - replaces the event's identities in other systems; null clears them
  },
  eventId,
});
```

**`entryProfile`** states how the event accepts entries, and how many — the way a director sets it when
there is no sanctioning step to carry the sizes in. It is **merged** key by key into the existing
profile, so an edit that names only the sizes keeps what it does not show (`selectionProcess`,
`extensions`, ...). A key set to `null` removes it; `entryProfile: null` clears the whole profile, as
does removing its last key. The merged profile is validated as stored, and an invalid one is refused
with `INVALID_VALUES`, leaving the event unchanged.

```ts
engine.modifyEvent({
  eventId,
  eventUpdates: {
    entryProfile: {
      entriesLimit: 48, // optional - how many entries the event accepts
      targetDrawSize: 32, // optional - intended MAIN draw size before a draw exists
      qualifyingDrawSize: 16, // optional - the simple case: one qualifying draw of this size
      qualifiersCount: 4, // optional - how many qualifiers enter MAIN; must be fewer than qualifyingDrawSize
      // qualifyingProfiles, // optional - [{ roundTarget, structureProfiles: [{ stageSequence, drawSize, qualifyingPositions }] }]
      wildcardCount: 2, // optional - MAIN places held for wildcards
      // selectionProcess, // optional - SelectionProcessEnum value
      selectionScaleName: 'U18', // optional - which scale orders acceptance
      waitlistEnabled: true, // optional boolean
    },
  },
});
```

- `qualifyingProfiles` states multi-structure qualifying (pre-qualifying with `stageSequence` 1 and 2,
  or several structures feeding different MAIN rounds) and mirrors the draw generator's input of the same
  name. It replaces `qualifyingDrawSize` and `qualifiersCount`: a profile carrying both is refused, so
  switching shapes takes nulling the simple keys in the same call.
- Sizes are positive whole numbers (`qualifiersCount` and `wildcardCount` may be 0); qualifier and
  wildcard places together may not exceed `targetDrawSize`; a structure profile's `qualifyingPositions`
  must be fewer than its `drawSize`.

---

## modifyEventMatchUpFormatTiming

Overrides the average and/or recovery minutes of a `matchUpFormat` for one event, stored in the event's
`SCHEDULE_TIMING` extension.

```ts
engine.modifyEventMatchUpFormatTiming({
  recoveryMinutes: 30,
  averageMinutes: 90,
  matchUpFormat: 'SET3-S:6/TB7',
  eventId,
});
```

The override is keyed by the event's category: `category.categoryName`, else `category.ageCategoryCode`, else the
event's own `eventId` when it has no category. Every reader resolves the same key (`getMatchUpFormatTiming`,
`getEventMatchUpFormatTiming` and the auto-schedulers), so an event with no category is scheduled by its override and
other events stay on the policy.

The minutes are stored under the event's type (`minutes: { [eventType]: n }`). For a TEAM event they are stored under
`default`; its SINGLES and DOUBLES lines read the `default` minutes when they state none for their own type, so the
override times every line of the event that plays the format. An override stored under `TEAM` by an earlier release is
read as `default`.

---

## modifyPairAssignment

Modifies an individualParticipantId within a PAIR particiapnt entered into an event or draw. Will clean up (delete) any PAIR participants that are not entered into any other draws or events.

```ts
// a PAIR entered in the doubles event, and a new individual to replace one of its members
const doublesEventId = 'docs-doubles';
const { participants: pairs } = engine.getParticipants({ participantFilters: { participantTypes: [PAIR] } });
const pair = pairs.find(({ participantId }) =>
  engine.getEvent({ eventId: doublesEventId }).event.entries.some((entry) => entry.participantId === participantId),
);
const { participant: replacement } = engine.addParticipant({
  participant: {
    participantType: INDIVIDUAL,
    participantRole: participantRoles.COMPETITOR,
    person: { standardGivenName: 'Ada', standardFamilyName: 'Reyes' },
  },
  returnParticipant: true,
});
// the replacement must be entered in the event as UNGROUPED or UNPAIRED; otherwise INVALID_PARTICIPANT_ID
engine.addEventEntries({
  participantIds: [replacement.participantId],
  entryStatus: UNGROUPED,
  eventId: doublesEventId,
});

engine.modifyPairAssignment({
  replacementIndividualParticipantId: replacement.participantId,
  existingIndividualParticipantId: pair.individualParticipantIds[0],
  participantId: pair.participantId,
  eventId: doublesEventId, // optional if drawId is provided
  // drawId, // optional if eventId is provided; scopes change to specified draw
  // uuids, // optional array of uuids for use when generating new participant
});
```

---

## refreshEventDrawOrder

Renumbers the event's display order (`drawOrder`) to 1..n without gaps, for example after a draw or a flight has been
deleted. Flights come first, each placed by its draw's `drawOrder`, else its own `drawOrder`, else its `flightNumber`;
draws that have no flight follow, by `drawOrder`. A flight's `flightNumber` is never changed.

```ts
engine.refreshEventDrawOrder({ eventId });
```

---

## removeEventMatchUpFormatTiming

Removes the event's timing overrides (its `SCHEDULE_TIMING` extension), returning the event to the scheduling policy.

```ts
engine.removeEventMatchUpFormatTiming({ eventId });
```

---

## removeScaleValues

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`removeScaleValues`](/docs/implementation/records/removeScaleValues).

## removeSeeding

```ts
engine.removeSeeding({
  entryStatuses: [DIRECT_ACCEPTANCE], // optional array of entryStatues to consider
  scaleName: 'U18', // optional - override default scaleName, event.category.categoryName || event.category.ageCategoryCode
  drawId, // optional - to scope participants to entries in a specific draw
  stage: MAIN, // optinal - scope participants to entries in a specific stage of draw
  eventId,
});
```

---

## setEventDates

Where startDate and/or endDate are strings 'YYYY-MM-DD'. Can be used to set `startDate` and `endDate` independently.

```ts
engine.setEventDates({
  activeDates: ['2026-06-02', '2026-06-03', '2026-06-06'], // optional array of dates from startDate to endDate
  // weekdays, // optional array of [MON, TUE, ...] // use { weekDayConstants }
  startDate: '2026-06-02', // optional
  endDate: '2026-06-06', // optional
  eventId, // required
});
```

Every date is checked before anything is written: a `startDate` or `endDate` outside the tournament's dates is refused
with `INVALID_DATE` (`context.dates` names them) and the event is left as it was.

An event's range always lies inside the tournament's. A new event takes the tournament's dates, and a later
[`setTournamentDates`](/docs/governors/tournament-governor#settournamentdates) carries it along: an event whose range
equals the tournament's follows every tournament change, and a range narrowed with `setEventDates` is kept, cut to the
new tournament range, or reset to it when none of it is left.

The new dates land even when scheduled matchUps of the event now sit on days it does not play (see
[Event playing days](./schedule-governor.md#event-playing-days)): the result carries one `EVENT_DATE_INACTIVE` warning
per such matchUp, `{ code, message, matchUpId, eventId, scheduledDate, reason }`. `modifyEvent` returns the same
warnings when its `eventUpdates` change the event's dates.

---

## setEventEndDate

Sets only the end date for an event. Part of the setEventDates family of methods.

```ts
engine.setEventEndDate({
  eventId, // required
  endDate: '2026-06-06', // required - 'YYYY-MM-DD'
});
```

**Purpose:** Update event end date independently of start date.

---

## setEventStartDate

Sets only the start date for an event. Part of the setEventDates family of methods.

```ts
engine.setEventStartDate({
  eventId, // required
  startDate: '2026-06-02', // required - 'YYYY-MM-DD'
});
```

**Purpose:** Update event start date independently of end date.

---

## setEventDisplay

Defines publish status for attributes of `participants` and `matchUp` schedules which are returned by [getEventData](/docs/governors/query-governor#geteventdata) and [competitionScheduleMatchUps](/docs/governors/query-governor#competitionschedulematchups).

```ts
const displaySettings = {
  draws: {
    default: {
      participantAttributes: { participantName: true }, // { [attribute]: boolean }
      // an array of attribute settings to be applied to specified dates
      scheduleDetails: [
        {
          attributes: { scheduledTime: false },
          dates: [], // empty array or undefined specifies that attribute setting apply to all scheduledDates
        },
      ],
    },
    [drawId]: {},
  },
};

engine.setEventDisplay({
  displaySettings,
  eventId,
});
```

A hidden attribute stays hidden from the fields derived from it: with `scheduledTime: false`, a published schedule's
`isoDateString` is refigured from the date alone, and a time after recovery reckoned from the hidden time is withheld.

---

## updateDrawIdsOrder

Updates the display order of the event's draws: the `drawOrder` of each `drawDefinition`, and the `drawOrder` of each
flight in the event's `flightProfile`, including flights whose draw has not been generated.

A flight's `flightNumber` is not changed. It is the flight's level, fixed when the flight is made, and ranking points
are awarded by it (the `flights` values of an award profile), so reordering draws for display never changes the
points a flight earns.

```ts
// a second draw in the event, then the two in reverse order
const { drawDefinition } = engine.generateDrawDefinition({ eventId, drawSize: 16, drawName: 'Second draw' });
engine.addDrawDefinition({ drawDefinition, eventId });

engine.updateDrawIdsOrder({
  eventId,
  orderedDrawIdsMap: {
    [drawDefinition.drawId]: 1,
    [drawId]: 2,
  },
});
```

---

## validateCategory

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`validateCategory`](/docs/implementation/validation/validateCategory).
