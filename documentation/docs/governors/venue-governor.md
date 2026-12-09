---
title: Venue Governor
---

## addCourt

Add a court to a Venue. See **court** under **venue** in [Type Defs](/docs/types/typedefs#venue).

```ts
const court = {
  altitude: 120, // optional
  courtDimensions: '23.77m x 10.97m', // optional
  courtId: 'centre-court', // generated automatically if not provided
  courtName: 'Centre Court',
  dateAvailability: [{ startTime: '08:00', endTime: '20:00' }], // optional - see below
  latitude: '51.4341', // optional
  longitude: '-0.2141', // optional
  onlineResources: [], // optional
  pace: 'MEDIUM', // optional - string; ITF enums
  surfaceCategory: CLAY, // optional - surface constant, e.g. CLAY, HARD, GRASS, CARPET, or ARTIFICIAL
  surfaceType: 'Red clay', // string; see: https://www.itftennis.com/en/about-us/tennis-tech/recognised-courts/
  surfacedDate: '2026-01-15', // optional
};

engine.addCourt({ venueId, court });
```

---

## addCourts

Convenience function to bulk add courts to a Venue. Only adds **dateAvailability** and **courtName**. See [Scheduling](/docs/concepts/venues-courts). A `dateAvailability` holds at most one window per date and one undated window; a second is refused with `INVALID_VALUES` (see [One Window Per Date](../concepts/venues-courts.md#one-window-per-date)). See examples in [Creating Courts](../concepts/venues-courts.md#creating-courts).

```ts
const dateAvailability = [
  {
    date: '2020-01-01T00:00', // if no date is provided then this profile will be used as default
    startTime: '07:00',
    endTime: '19:00',
    bookings: [
      { startTime: '07:00', endTime: '08:30', bookingType: 'PRACTICE' },
      { startTime: '08:30', endTime: '09:00', bookingType: 'MAINTENANCE' },
      { startTime: '13:30', endTime: '14:00', bookingType: 'MAINTENANCE' },
    ],
  },
];
engine.addCourts({
  venueAbbreviationRoot: false, // optional boolean; whether to use venue.venueAbbreviation in court naming
  dateAvailability, // optional -- see definition in Tournament Engine API
  courtNameRoot: 'Court', // optional; defaults to 'Court'
  courtNames: ['Court 1', 'Court 2', 'Court 3'], // optional
  courtsCount: 3, // optional, can be added/modified later; also can be derived from courtNames.length
  venueId,
});
```

---

## addVenue

Adds **venueId** if not provided. See examples in [Creating Venues](../concepts/venues-courts.md#creating-venues).

```ts
engine.addVenue({
  venue: {
    venueName: 'Riverside Club',
    defaultStartTime: '08:00', // optional - HH:MM format, paired with defaultEndTime
    defaultEndTime: '21:00', // optional - HH:MM format, paired with defaultStartTime
    dateAvailability: [{ startTime: '08:00', endTime: '21:00' }], // optional - venue-level date availability (same structure as court dateAvailability)
    isPrimary: true, // optional boolean - designates this as the tournament's primary venue
  },
  context: { source: 'registration' }, // optional - adds detail in CONTEXT extension
});
```

**Notes:**

- `defaultStartTime` and `defaultEndTime` must be provided **together** — setting only one returns an error
- `defaultEndTime` must be after `defaultStartTime`
- These defaults are inherited by all courts in the venue. See [Venue-Level Scheduling Constraints](../concepts/venues-courts.md#venue-level-scheduling-constraints)
- Setting `isPrimary: true` automatically clears `isPrimary` from any previously-primary venue (at most one venue can be primary). See [Primary Venue](../concepts/venues-courts.md#primary-venue). The venue that loses the flag is announced with a `modifyVenue` notice (as with `modifyVenue`)

---

## addVenueOtherId

Upserts a `UnifiedVenueID` entry into a venue's `venueOtherIds[]` array — the CODES mechanism for recording that the same physical venue is known by a different id at another organisation (a federation, a canonical facility registry, an upstream league site). The venue analog of [addPersonOtherId](./participant-governor.md#addpersonotherid).

```ts
engine.addVenueOtherId({
  venueId, // required — locates the venue WITHIN this tournamentRecord
  organisationId: 'facility-registry', // required — the issuing organisation (string)
  otherVenueId: 'FAC-01234', // required — the venue's id in THAT organisation's namespace
  uniqueOrganisationName: 'Facility Registry', // optional — human-readable name for the organisation
});
```

**Two distinct ids.** `venueId` locates the venue inside the current `tournamentRecord`; `otherVenueId` is the value stored into the entry's `UnifiedVenueID.venueId` field — the id in the _other_ organisation's namespace (an ALTA facility number, an ITA institution slug, a `courthive-facilities` `facilityId`).

**Semantics:**

- **Upsert by `organisationId`**: if the venue already has an entry under the given `organisationId`, that entry's `venueId` (and optional `uniqueOrganisationName`) is replaced. Otherwise a new entry is appended with `createdAt`.
- **Idempotent**: re-applying the same `(organisationId, otherVenueId)` is a no-op; the array does not grow.
- **Organisation-agnostic**: the factory neither validates nor interprets `organisationId`. Callers choose what it means — a federation id, a canonical-registry id from a downstream service, anything stable within the consuming application.
- Dispatches a `MODIFY_VENUE` notice.

**Errors:**

- `MISSING_VENUE_ID` — standard parameter check.
- `MISSING_VALUE` — when `organisationId` or `otherVenueId` is empty.
- `VENUE_NOT_FOUND` — when no venue in the resolved records matches `venueId`.

**Purpose:** give a physical place one identity across providers. A venue entered independently in two tournaments — or held canonically by a facility registry — can be reconciled without the factory taking a position on whose id is authoritative.

---

## deleteCourt

```ts
engine.deleteCourt({
  courtId,
  force: true, // override warnings about matchUps scheduled on specified court
});
```

A scheduling policy can allow the change without `force`: when `force` is not given, `allowModificationWhenMatchUpsScheduled.courts` in the applied [scheduling policy](../policies/scheduling.md) decides. An explicit `force` (`true` or `false`) always wins; with neither, the call is refused.

---

## deleteCourts

Bulk delete multiple courts. A court with scheduled matchUps is refused unless `force: true`, in which case all relevant matchUps will be unscheduled.

Each court is its own item, deleted in order. A refused court leaves the record unchanged and the courts after it are still attempted; a court that is deleted stays deleted. `results` holds one entry per `courtId`, in order: `{ index, courtId, success: true }` or `{ index, courtId, error, info? }`. When any court is refused, the first refusal is also the call's own `error`, as before, with `committed: true` if any court was deleted, so the deleted courts' notices are still delivered.

This item-by-item behaviour applies **within this one call**. Inside an `executionQueue`, a refused directive stops the queue instead: see [A call, a bulk call's items, and a queue](/docs/engines/mutation-engines#a-call-a-bulk-calls-items-and-a-queue).

```ts
const { success, error, committed, results } = engine.deleteCourts({
  courtIds: venue.courts.slice(0, 2).map((court) => court.courtId),
  force: true, // override warnings about matchUps scheduled on specified courts
});
```

---

## deleteVenue

If a venue has scheduled matchUps then it will not be deleted unless `{ force: true }` in which case all relevant matchUps will be unscheduled.

A scheduling policy can allow the change without `force`: when `force` is not given, `allowModificationWhenMatchUpsScheduled.venues` in the applied [scheduling policy](../policies/scheduling.md) decides. An explicit `force` (`true` or `false`) always wins; with neither, the call is refused.

Deleting a primary venue does **not** auto-promote another venue — the caller must explicitly designate a new primary via `modifyVenue`.

Deleting a venue also removes every transit pair that names it (see [setVenueTransit](#setvenuetransit)), in the record where it is deleted.

```ts
engine.deleteVenue({ venueId, force: true });
```

---

## deleteVenues

If a venue has scheduled matchUps then it will not be deleted unless `{ force: true }` in which case all relevant matchUps will be unscheduled. See examples: [Modifying Venues](../concepts/venues-courts.md#modifying-venues).

```ts
engine.deleteVenues({ venueIds: [venueId], force: true });
```

---

## disableCourts

```ts
engine.disableCourts({
  courtIds: [courtId],
  dates: ['2026-06-02'], // optional - if not provided, courts will be disabled for all dates
});
```

A court disabled for all dates stores `disabled: true`; one disabled on some dates stores `disabled: { dates }`. Both
are valid against the CODES schema (`Disabled`), and `disableVenues` stores `disabled: true` on a venue.

Read with `ignoreDisabled` (as scheduling does), a court disabled on some dates is left out on those dates. On the
other dates it asks about, its undated availability is returned as an entry for each date, so a court that holds only
an undated availability keeps its hours there. The court's dated entries come first (those on a disabled date
dropped), then one entry per date asked about, in the order the dates are given, copying the first undated entry with
that `date` added. A date the court holds a dated entry for takes no undated entry. The dates are matched as given, as
strings.

`disableCourts`, `enableCourts`, `disableVenues` and `enableVenues` send a `modifyVenue` notice for each venue
they changed, and none for a venue already in the requested state.

---

## disableVenues

```ts
engine.disableVenues({ venueIds: [venueId] });
```

---

## enableCourts

```ts
engine.enableCourts({
  enableAll: false, // optional boolean; when true, courtIds is not required
  courtIds: [courtId],
  dates: ['2026-06-02'], // optional - array of dates to enable (if they have been disabled)
});
```

---

## enableVenues

```ts
engine.enableVenues({ venueIds: [venueId], enableAll: false }); // enableAll: true needs no venueIds
```

---

## generateCourts

Generates court objects. Convenience method for quickly creating courts during testing or initial setup. The courts
are returned, not added to any venue; add them with `addCourt` or `modifyVenue`.

```ts
const { courts } = engine.generateCourts({
  count: 10, // required - number of courts to generate
  namePrefix: 'Court', // optional - names courts 'Court 1', 'Court 2', ...
  idPrefix: 'court', // optional - courtIds `${idPrefix}-1`, `${idPrefix}-2`, ...
  courtNames: ['Centre Court'], // optional - array of custom court names (by index, from the start)
  uuids: ['centre-court'], // optional - array of courtIds to use (by index, from the start)
  dates: ['2026-06-01', '2026-06-02'], // optional - availability dates; defaults to the tournament's startDate..endDate
  startTime: '08:00', // optional - court availability start (default '08:00')
  endTime: '20:00', // optional - court availability end (default '20:00')
});
```

**Returns:**

```ts
{
  courts: Court[];  // Array of generated court objects
  success: boolean;
}
```

**Notes:**

- Without `courtNames` or `namePrefix`, courts have no `courtName`
- Without `uuids` or `idPrefix`, courtIds are generated UUIDs
- Each court gets one `dateAvailability` entry per date, from `startTime` to `endTime`
- No venue is modified

---

## getCompetitionVenues

Returns all venues from all tournaments in competition engine state, with optional filtering.

```ts
const { venues, venueIds } = competitionEngine.getCompetitionVenues({
  requireCourts: true, // optional - only include venues that have courts
  dates: ['2026-06-01'], // optional
});
```

**Returns:**

```ts
{
  venues: Venue[];      // Array of venues from all tournaments
  venueIds: string[];   // venueIds of the returned venues
  error?: ErrorType;    // MISSING_TOURNAMENT_RECORDS
}
```

**Use Cases:**

- Getting all venues across multi-tournament competition
- Cross-tournament venue scheduling
- Competition-wide court availability analysis
- Building unified venue selection UI

**Notes:**

- Aggregates venues from all tournament records in competition state
- Removes duplicate venues (same venueId across tournaments)
- Returns copies of the venues
- Use `getVenuesAndCourts()` for single-tournament queries

---

## getCourts

Returns copies of the courts of the tournament's venues, each with its `venueId` added. See examples: [Retrieving Venue Information](../concepts/venues-courts.md#retrieving-venue-information).

```ts
const { courts } = engine.getCourts({
  venueId, // optional - specific venue
  venueIds: [venueId], // optional - specific venues (omit both for all venues)
});
```

**Returns:**

```ts
{
  courts: (Court & { venueId: string })[];
}
```

**Court Properties:**

- `dateAvailability` - Availability schedules, as stored
- `courtName` - Display name
- `courtId` - Unique identifier
- `venueId` - The venue the court belongs to

**Use Cases:**

- Building court selection dropdowns
- Checking court availability
- Getting schedulable courts for specific dates
- Court management interfaces

---

## getVenueTransits

Returns the transit between venues as stored (`venueTransits`, the pairs each record states), the effective minutes by
direction (`transitPairs`: a symmetric pair both ways, a one-way pair one way; where linked records state one pair
differently, the greater), and the attached scheduling policy's default (`defaultMinutes`, absent when no policy states
one). See [the scheduling pipeline](../concepts/scheduling-pipeline.md), § 3.4.

```ts
const { venueTransits, transitPairs, defaultMinutes } = engine.getVenueTransits();
```

---

## getVenuesAndCourts

Returns venues and courts from a tournament record or competition, with optional filtering and hydration.

```ts
const { venues, courts } = engine.getVenuesAndCourts({
  venueIds: [venueId], // optional - filter to specific venues
  dates: ['2026-06-01'], // optional - filter by date
  ignoreDisabled: true, // optional - exclude disabled items
  convertExtensions: true, // optional - convert extension format
});
```

**Returns:**

```ts
{
  venues: HydratedVenue[];  // Array of venue objects with computed properties
  courts: HydratedCourt[];  // Array of court objects from all venues
}
```

**Hydrated Venue Properties:**

- All standard venue properties
- `courts` array with court objects
- Disability status from extensions
- Computed availability information

**Examples:**

```ts
// Get all venues and courts
const { venues, courts } = engine.getVenuesAndCourts();

// Get specific venues only
const { venues: selectedVenues } = engine.getVenuesAndCourts({
  venueIds: [venueId],
});

// Get courts available on specific dates
const { courts: availableCourts } = engine.getVenuesAndCourts({
  dates: ['2026-06-01', '2026-06-02'],
  ignoreDisabled: true,
});

// For competition engine (multi-tournament)
const { venues: competitionVenues, courts: competitionCourts } = competitionEngine.getVenuesAndCourts();
```

**Use Cases:**

- Building venue/court selection interfaces
- Scheduling UI data loading
- Availability analysis
- Venue management dashboards

**Notes:**

- Returns empty arrays if no venues exist
- Hydrated objects include computed properties not in raw data
- Use `ignoreDisabled: true` to exclude administratively disabled venues/courts
- Date filtering applies to court availability schedules

---

## modifyCourt

```ts
engine.modifyCourt({
  courtId,
  force: true, // applies only to dateAvailability, will remove scheduling information from matchUps where court is no longer available
  modifications: {
    // any of: courtName, dateAvailability, courtDimensions, onlineResources, surfaceCategory, surfacedDate,
    // surfaceType, altitude, latitude, longitude, notes, pace
    courtName: 'Centre Court',
    dateAvailability: [{ startTime: '09:00', endTime: '18:00' }],
    surfaceCategory: HARD,
    notes: 'Resurfaced in 2026',
  },
});
```

See examples: [Modifying Courts](../concepts/venues-courts.md#modifying-courts).

---

## modifyCourtAvailability

Modifies the `dateAvailability` attribute of a specified court. See [Scheduling](/docs/concepts/venues-courts).

The new availability is refused with `SCHEDULE_CONFLICT_COURT_UNAVAILABLE` (and the conflicting `matchUpIds`) when it leaves a matchUp scheduled on the court, and not yet completed, outside its windows. A matchUp is inside a window when its `scheduledTime` is at or after the window's `startTime` and at or before its `endTime`. The windows for a matchUp's `scheduledDate` are checked; when the new availability has none for that date, its undated (default) windows are checked. A refused call leaves the court unchanged. When `force` is not given, `allowModificationWhenMatchUpsScheduled.courts` in the applied [scheduling policy](../policies/scheduling.md) decides whether such a change is allowed.

```ts
const result = engine.modifyCourtAvailability({
  dateAvailability: [{ startTime: '09:00', endTime: '18:00' }],
  courtId,
  force: true, // optional - store the availability even when scheduled matchUps fall outside it
});
```

---

## modifyVenue

Courts present on venue will replaced with courts specified in parameters. If courts are not present in parameters, courts will be unchanged. See examples: [Modifying Venues](../concepts/venues-courts.md#modifying-venues).

See [Scheduling](/docs/concepts/venues-courts) for more detail on court `dateAvailability` and [Venue-Level Scheduling Constraints](../concepts/venues-courts.md#venue-level-scheduling-constraints) for venue-level defaults.

```ts
const modifications = {
  venueAbbreviation: 'RSC',
  onlineResources: [],
  venueName: 'Riverside Club',
  defaultStartTime: '08:00', // optional - HH:MM format; validated with existing or modified defaultEndTime
  defaultEndTime: '21:00', // optional - HH:MM format; validated with existing or modified defaultStartTime
  dateAvailability: [{ startTime: '08:00', endTime: '21:00' }], // optional - venue-level date availability
  isPrimary: true, // optional boolean - set or clear this venue as the tournament's primary venue
  courts: [
    {
      courtId, // an existing court is modified; a new courtId adds a court
      courtName: 'Custom Court 1',
      dateAvailability: [
        {
          date: '2020-01-01', // if no date is provided then `startTime` and `endTime` will be considered default values
          startTime: '16:30',
          endTime: '17:30',
        },
      ],
    },
  ],
};
engine.modifyVenue({ venueId, modifications });
```

A modification that removes a court with scheduled matchUps is refused unless `force: true` is passed or, when `force` is not given, the applied [scheduling policy](../policies/scheduling.md) sets `allowModificationWhenMatchUpsScheduled.venues`.

**Notes:**

- When modifying `defaultStartTime` or `defaultEndTime`, the engine validates the **resulting pair** (merging with existing values). For example, if the venue already has `defaultStartTime: '09:00'` and you modify only `defaultEndTime`, the pair `('09:00', newEndTime)` is validated.
- `dateAvailability` replaces the entire venue-level availability array when provided
- Setting `isPrimary: true` automatically clears `isPrimary` from any previously-primary venue. Setting `isPrimary: false` removes the property entirely (clean serialization). See [Primary Venue](../concepts/venues-courts.md#primary-venue)

---

## removeVenueTransit

Removes the transit stated for a pair of venues, which then takes the scheduling policy's default. A pair with a
sanctioned value cannot be removed.

```ts
const venueIdA = venueId;
const venueIdB = engine.addVenue({ venue: { venueName: 'Annex' } }).venue.venueId;
engine.setVenueTransit({ venueIds: [venueIdA, venueIdB], minutes: 45 });

engine.removeVenueTransit({ venueIds: [venueIdA, venueIdB], oneWay: false }); // oneWay: the direction of a one-way pair
```

---

## setVenueTransit

Sets the minutes to get between two venues: when a participant's consecutive matchUps on a date are at different venues,
the later may not start before the earlier's play ends plus the **greater** of its recovery and the transit. The pair is
stored once in `tournamentRecord.scheduling.venueTransits`, in either order; with `oneWay: true` it runs from
`venueIds[0]` to `venueIds[1]` only. Minutes are whole and non-negative. A pair carrying a sanctioned value is never set
below it. Venues sharing a `facilityId` need no transit; a pair with no stated minutes takes the policy's
`defaultTimes.transitMinutes` (30 in the default scheduling policy). See
[the scheduling pipeline](../concepts/scheduling-pipeline.md), § 3.4.

```ts
const venueIdA = venueId;
const venueIdB = engine.addVenue({ venue: { venueName: 'Annex' } }).venue.venueId;
engine.setVenueTransit({ venueIds: [venueIdA, venueIdB], minutes: 45 });
engine.setVenueTransit({ venueIds: [venueIdB, venueIdA], minutes: 60, oneWay: true });
```

---

## setVenueTransits

Sets many pairs at once, as a sanctioning import or a venues page would: each entry is
`{ venueIds, minutes, oneWay?, sanctioned? }`, validated as in `setVenueTransit`. A sanctioned value is kept beside the
minutes in effect and is a floor for them. With `replace: true`, pairs not given are removed, except sanctioned ones.

```ts
const venueIdA = venueId;
const venueIdB = engine.addVenue({ venue: { venueName: 'Annex' } }).venue.venueId;
const sanctioningId = 'sanction-1'; // the sanctioning record that fixed the value
engine.setVenueTransits({
  venueTransits: [{ venueIds: [venueIdA, venueIdB], minutes: 45, sanctioned: { minutes: 40, sanctioningId } }],
  replace: false,
});
```

---
