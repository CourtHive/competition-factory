---
title: Venues and Courts
---

## Overview

Venues and courts are the physical foundation of tournament scheduling. The Competition Factory provides comprehensive venue and court management, enabling everything from simple single-venue tournaments to complex multi-venue professional events with shared resources.

## Venue Structure

A **venue** represents a physical location that contains one or more courts. Venues are stored in the tournament record and can be shared across multiple linked tournaments.

### Venue Properties

```ts
{
  venueId: string;              // Unique identifier (UUID)
  venueName: string;            // Display name
  venueAbbreviation?: string;   // Short name for schedules

  // Canonical cross-tournament facility identity. Defaults to `venueId` — a venue
  // is its own facility unless several record-level venues are deduped to one
  // physical facility (courthive-facilities). Read into the read-model
  // `facility_id` by `cast()`; the join key for "tournaments at this facility".
  facilityId?: string;

  // Location information
  addresses?: {
    addressLine1?: string;
    addressLine2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    countryCode?: string;
    timeZone?: string;          // IANA timezone (e.g., 'America/New_York')
    latitude?: string | number; // GPS coordinates live on the address, not the venue
    longitude?: string | number;
  }[];

  // Venue details
  courts?: Court[];             // Array of court objects

  // Default operating hours (applied to all courts)
  defaultStartTime?: string;    // HH:MM format (e.g., '09:00')
  defaultEndTime?: string;      // HH:MM format (e.g., '17:00')

  // Venue-level availability (date-specific overrides and bookings)
  dateAvailability?: DateAvailability[];

  // Primary venue designation
  isPrimary?: boolean;          // At most one venue per tournament

  // Optional metadata
  notes?: string;
  onlineResources?: Array<{
    resourceType?: string;      // 'EMAIL', 'OTHER', 'SOCIAL_MEDIA', 'URL'
    resourceSubType?: string;
    identifier?: string;        // e.g. the URL
    name?: string;
  }>;
}
```

### Creating Venues

```ts
import { tournamentEngine } from 'competition-factory';

// Create a venue
const result = tournamentEngine.addVenue({
  venue: {
    venueName: 'Central Tennis Club',
    venueAbbreviation: 'CTC',
    addresses: [
      {
        addressLine1: '123 Tennis Drive',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
        countryCode: 'USA',
        timeZone: 'America/Chicago',
      },
    ],
  },
});

const { venue } = result;
console.log(venue.venueId); // Generated UUID
```

### Modifying Venues

**API Reference:** [addVenue](/docs/governors/venue-governor#addvenue)

```ts
// Update venue properties
tournamentEngine.modifyVenue({
  venueId: venueId,
  modifications: {
    venueName: 'Central Tennis & Pickleball Club',
    notes: 'Indoor courts available',
  },
});

// Delete a venue (removes all courts)
tournamentEngine.deleteVenues({
  venueIds: [venueId],
});
```

---

## Court Structure

A **court** represents an individual playing surface within a venue. Courts have detailed availability scheduling and can be booked for non-match purposes.

### Court Properties

**API Reference:** [modifyVenue](/docs/governors/venue-governor#modifyvenue)

**API Reference:** [deleteVenues](/docs/governors/venue-governor#deletevenues)

```ts
{
  courtId: string;              // Unique identifier (UUID)
  courtName: string;            // Display name (e.g., 'Court 1', 'Centre Court')
  venueId?: string;             // Parent venue reference

  // Court attributes
  altitude?: number;            // Elevation in meters
  discipline?: string;          // The sport this court is for — see Court Discipline below
  surfaceCategory?: string;     // 'ARTIFICIAL', 'CARPET', 'CLAY', 'GRASS', 'HARD'
  surfaceType?: string;         // free text, e.g. a product name
  indoorOutdoor?: string;       // 'INDOOR', 'OUTDOOR', 'MIXED'
  courtDimensions?: string;     // Dimensions description

  // Lighting
  floodlit?: boolean;           // Has lights for night play (lighting/lightingType are not Court attributes)

  // Scheduling
  dateAvailability?: DateAvailability[];  // When court is available

  // Optional metadata
  notes?: string;
  latitude?: string;            // GPS coordinates
  longitude?: string;
  onlineResources?: Array<{
    resourceType?: string;      // 'EMAIL', 'OTHER', 'SOCIAL_MEDIA', 'URL'
    identifier?: string;
  }>;
}
```

### Court Discipline

`court.discipline` says what sport a court **is** for. CODES is sport-agnostic, and a venue can hold a mix — three padel courts beside eight tennis courts, or a beach-volleyball pit.

```ts
tournamentEngine.modifyVenue({
  venueId: venueId,
  modifications: {
    courts: [{ courtId: courtId, courtName: 'Padel 1', discipline: 'PADEL' }],
  },
});
```

The curated vocabulary is `TENNIS`, `BEACH_TENNIS`, `WHEELCHAIR_TENNIS`, `PADEL`, `PICKLEBALL`, `VOLLEYBALL`, `BEACH_VOLLEYBALL` — but the type is deliberately **open** and accepts any string, so a new sport needs no factory release. Normalize incoming values with `normalizeDiscipline`, and constrain them to a fixed list with the `allowedDisciplines` policy where a provider requires one.

Two things it deliberately does not do:

- **Absent means unspecified, not `TENNIS`.** A court nobody has declared a discipline for is not evidence that it is a tennis court, and defaulting it would invent data.
- **It is not a list of capabilities.** A physical surface can serve several sports — a tennis court with pickleball lines, or a portable net dropped onto it. That is a court _capability_ and is deliberately not modelled here, because this field says what the court **is**: it is what makes a dedicated pickleball court distinguishable from a tennis court that sometimes hosts pickleball. Repurposing it to mean "can also host" turns one physical slab into two schedulable courts.

`Event.discipline` uses the same open vocabulary.

### Creating Courts

`addCourts` creates several courts from a count (`courtsCount`) or from names (`courtNames`); a call with neither
returns `ERR_MISSING_COURTS_INFO`. It returns the new `courtIds`:

```ts
// Add courts to a venue
const result = tournamentEngine.addCourts({
  venueId: venueId,
  courtNames: ['Court 1', 'Court 2'],
});

const { courtIds } = result;
console.log(courtIds); // Generated UUIDs

// Add one court with its attributes
const { court } = tournamentEngine.addCourt({
  venueId: venueId,
  court: {
    courtName: 'Stadium Court',
    surfaceCategory: 'HARD',
    indoorOutdoor: 'OUTDOOR',
    floodlit: true,
    notes: 'Priority court for finals',
  },
});
console.log(court.courtId); // Generated UUID
```

### Modifying Courts

**API Reference:** [addCourts](/docs/governors/venue-governor#addcourts)

```ts
// Update court properties
tournamentEngine.modifyCourt({
  courtId: courtId,
  modifications: {
    courtName: 'Centre Court',
    floodlit: true,
    notes: 'Stadium seating - 500 capacity',
  },
});

// A court cannot be moved to another venue: `venueId` is not a modifiable attribute
// (a modification naming only `venueId` returns ERR_NO_VALID_ATTRIBUTES)

// Delete courts
tournamentEngine.deleteCourts({
  courtIds: [courtId],
});
```

---

## Date Availability

`dateAvailability` defines when courts are available for scheduling matches. This is the most critical aspect of court configuration for automated scheduling.

### Basic Structure

**API Reference:** [modifyCourt](/docs/governors/venue-governor#modifycourt)

```ts
type DateAvailability = {
  date?: string; // ISO date (YYYY-MM-DD) - optional
  startTime?: string; // HH:MM format
  endTime?: string; // HH:MM format
  bookings?: Booking[]; // Reserved time blocks
};

type Booking = {
  startTime: string; // HH:MM format
  endTime: string; // HH:MM format
  bookingType?: BookingType; // see below
  notes?: string;
};
```

`bookingType` is a closed vocabulary, exported as
[`bookingTypeConstants`](../constants.mdx) and typed by `BookingTypeEnum`:

| Value         | Meaning                                  |
| ------------- | ---------------------------------------- |
| `SCHEDULED`   | Tournament match scheduled here          |
| `PRACTICE`    | Practice time                            |
| `MAINTENANCE` | Planned court maintenance or cleaning    |
| `DRYING`      | Surface drying after rain — reactive     |
| `RESERVED`    | Reserved for recreational/paying players |
| `BLOCKED`     | Generic unavailable, reason unspecified  |
| `CLOSED`      | Outside open hours, or explicitly closed |

`DRYING` is deliberately distinct from `MAINTENANCE` — maintenance is planned work that
can usually be deferred, drying is weather-driven and cannot be, and the AvailabilityEngine
ranks drying higher when the two overlap.

An unrecognised value does not throw: the AvailabilityEngine treats it as `BLOCKED` and
preserves the original string on `Block.reason`. See
[Court bookings → block types](../availability-engine/block-types-and-algorithms.md#court-bookings--block-types).

### Default Availability

When `date` is **not specified**, the availability applies to **all tournament dates**:

```ts
// Courts available 9 AM to 9 PM every day
tournamentEngine.addCourts({
  venueId: venueId,
  courtNames: ['Court 1'],
  dateAvailability: [
    {
      startTime: '09:00',
      endTime: '21:00',
    },
  ],
});
```

### Date-Specific Availability

When `date` **is specified**, the availability applies only to that date:

**API Reference:** [addCourts](/docs/governors/venue-governor#addcourts)

```ts
// Different hours on different days
const dateAvailability = [
  // Default availability (all days)
  {
    startTime: '09:00',
    endTime: '21:00',
  },
  // Sunday: Open later
  {
    date: '2024-03-17', // Sunday
    startTime: '12:00',
    endTime: '20:00',
  },
  // Finals day: Extended hours
  {
    date: '2024-03-24',
    startTime: '08:00',
    endTime: '23:00',
  },
];
```

### One Window Per Date

A court (or venue) has at most one availability window per date, and at most one undated (default) window. A dated window replaces the undated one for its date. Writers that store `dateAvailability` refuse a second window for the same date with `INVALID_VALUES`, and a `context` naming the date (`{ undated: true }` for a second undated window). `modifyCourtAvailability` first merges windows that overlap or touch, so only windows that stay apart are refused.

A gap in a day, such as a lunch closure, is a booking inside the one window:

```ts
// Morning and evening sessions (closed for lunch)
dateAvailability: [
  {
    startTime: '08:00',
    endTime: '21:00',
    bookings: [{ startTime: '13:00', endTime: '15:00', bookingType: 'CLOSED' }],
  },
];
```

### Court Bookings

Block out times when courts are reserved for non-match purposes:

```ts
dateAvailability: [
  {
    date: '2024-03-20',
    startTime: '09:00',
    endTime: '21:00',
    bookings: [
      {
        startTime: '12:00',
        endTime: '13:00',
        bookingType: 'MAINTENANCE',
        notes: 'Court resurfacing inspection',
      },
      {
        startTime: '16:00',
        endTime: '17:30',
        bookingType: 'PRACTICE',
        notes: 'Seeded player practice - Reserved',
      },
    ],
  },
];
```

The scheduling engine will **not schedule matches** during booked times.

### Updating Court Availability

```ts
// Add or modify date availability
tournamentEngine.modifyCourtAvailability({
  courtId: courtId,
  dateAvailability: [
    {
      date: '2024-03-21',
      startTime: '10:00',
      endTime: '20:00',
      bookings: [
        {
          startTime: '14:00',
          endTime: '15:00',
          bookingType: 'BLOCKED',
          notes: 'Trophy presentation ceremony',
        },
      ],
    },
  ],
});
```

The change is refused with `SCHEDULE_CONFLICT_COURT_UNAVAILABLE` when a matchUp already scheduled on the court, and not yet completed, would fall outside the new windows for its date (or, when there are none for that date, outside the undated windows). Pass `force: true` to store it anyway; see [modifyCourtAvailability](../governors/venue-governor.md#modifycourtavailability).

---

## Venue-Level Scheduling Constraints

Venues can define default operating hours and date-specific availability that automatically apply to all of their courts. This eliminates the need to set availability on every court individually and ensures courts cannot operate outside the venue's open hours.

### Default Operating Hours

Use `defaultStartTime` and `defaultEndTime` to set the venue's standard operating hours. These are inherited by all courts that belong to the venue.

```ts
const result = tournamentEngine.addVenue({
  venue: {
    venueName: 'Central Tennis Club',
    defaultStartTime: '09:00',
    defaultEndTime: '17:00',
  },
});

// Courts added to this venue will be constrained to 09:00-17:00
tournamentEngine.addCourts({
  venueId: result.venue.venueId,
  courtsCount: 4,
});
```

**Validation rules:**

- Both `defaultStartTime` and `defaultEndTime` are **required together** — you cannot set just one
- `defaultEndTime` must be **after** `defaultStartTime`
- Times use **24-hour `HH:MM` format** (e.g., `'09:00'`, `'17:00'`)

**API Reference:** [addVenue](/docs/governors/venue-governor#addvenue)

### Venue-Level Date Availability

For more granular control, venues support a `dateAvailability` array — the same structure used on courts. This lets you define date-specific hours and bookings at the venue level.

```ts
tournamentEngine.addVenue({
  venue: {
    venueName: 'Central Tennis Club',
    defaultStartTime: '08:00',
    defaultEndTime: '20:00',
    dateAvailability: [
      // Special hours on finals day
      {
        date: '2024-03-24',
        startTime: '10:00',
        endTime: '14:00',
      },
      // Venue-wide maintenance window
      {
        date: '2024-03-20',
        startTime: '08:00',
        endTime: '20:00',
        bookings: [
          {
            startTime: '12:00',
            endTime: '14:00',
            bookingType: 'MAINTENANCE',
            notes: 'Facility-wide maintenance',
          },
        ],
      },
    ],
  },
});
```

### How Courts Inherit Venue Constraints

When courts are retrieved (e.g. via `getVenuesAndCourts()`), the engine applies venue constraints to compute effective court availability using **intersection logic**:

**If a court has no `dateAvailability`:**

The court fully inherits from the venue — either from the venue's `dateAvailability` array or from `defaultStartTime`/`defaultEndTime`.

**If a court has its own `dateAvailability`:**

The engine intersects court and venue availability:

- **Start time** = the **later** of the court and venue start times
- **End time** = the **earlier** of the court and venue end times
- **Bookings** from both court and venue are **merged**

This means a court can never operate outside its venue's hours, but it can have a narrower window.

```ts
// Venue: 09:00 - 17:00
// Court has: 07:00 - 19:00
// Effective: 09:00 - 17:00  (venue constrains the court)

// Venue: 09:00 - 17:00
// Court has: 10:00 - 15:00
// Effective: 10:00 - 15:00  (court's narrower window is preserved)
```

### Venue Availability Precedence

When determining which venue constraint applies to a given date, the engine uses this precedence:

1. **Date-specific entry** in the venue's `dateAvailability` (exact date match)
2. **Dateless default entry** in the venue's `dateAvailability` (applies to all dates)
3. **`defaultStartTime` / `defaultEndTime`** on the venue

```ts
// Example: venue with both defaults and a date-specific override
const venue = {
  venueName: 'Tennis Complex',
  defaultStartTime: '08:00',
  defaultEndTime: '20:00',
  dateAvailability: [{ date: '2024-01-15', startTime: '10:00', endTime: '14:00' }],
};

// Jan 15: uses date-specific entry → 10:00-14:00
// Jan 16: uses defaultStartTime/defaultEndTime → 08:00-20:00
```

### Updating Venue Defaults

You can set or update venue scheduling attributes via `modifyVenue`:

```ts
tournamentEngine.modifyVenue({
  venueId: venueId,
  modifications: {
    defaultStartTime: '09:00',
    defaultEndTime: '17:00',
  },
});

// Add venue-level date availability
tournamentEngine.modifyVenue({
  venueId: venueId,
  modifications: {
    dateAvailability: [{ date: '2024-03-20', startTime: '10:00', endTime: '14:00' }],
  },
});
```

**API Reference:** [modifyVenue](/docs/governors/venue-governor#modifyvenue)

---

## Primary Venue

A tournament can designate one venue as its **primary venue**. This is useful for surfacing a "tournament address" in display, search, or federation reporting — since tournaments themselves don't have addresses in the data schema, only venues do.

### Setting a Primary Venue

Set `isPrimary: true` when adding or modifying a venue:

```ts
// When adding a new venue
engine.addVenue({
  venue: {
    venueName: 'National Tennis Center',
    isPrimary: true,
    addresses: [
      {
        addressLine1: '123 Tennis Drive',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    ],
  },
});

// When modifying an existing venue
engine.modifyVenue({
  venueId: venueId,
  modifications: { isPrimary: true },
});
```

### Auto-Clear Behavior

At most one venue can be primary per tournament. Setting `isPrimary: true` on a venue **automatically clears** `isPrimary` from any previously-primary venue — no need for two API calls.

### Clearing the Primary Flag

Setting `isPrimary: false` (or any falsy value) via `modifyVenue` removes the property entirely, keeping serialization clean:

```ts
engine.modifyVenue({
  venueId: venueId,
  modifications: { isPrimary: false },
});
```

### Deleting a Primary Venue

Deleting a primary venue does **not** auto-promote another venue. The caller must explicitly designate a new primary if needed.

### Tournament Address

`getTournamentInfo()` automatically derives `tournamentAddress` from the primary venue's first address:

```ts
const { tournamentInfo } = engine.getTournamentInfo();
console.log(tournamentInfo.tournamentAddress);
// { addressLine1: '123 Tennis Drive', city: 'Austin', state: 'TX', postalCode: '78701' }
```

If there is no primary venue or it has no addresses, `tournamentAddress` is omitted.

### Mock Generation

`venueProfiles` passed to `generateTournamentRecord` or `modifyTournamentRecord` also support `isPrimary`:

```ts
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  venueProfiles: [
    { courtsCount: 4, venueName: 'Main Venue', isPrimary: true },
    { courtsCount: 2, venueName: 'Practice Courts' },
  ],
});
```

**API Reference:** [addVenue](/docs/governors/venue-governor#addvenue), [modifyVenue](/docs/governors/venue-governor#modifyvenue), [getTournamentInfo](/docs/governors/tournament-governor#gettournamentinfo)

---

## Scheduling Integration

### How Automated Scheduling Uses Venues/Courts

When you call `scheduleMatchUps()` or `scheduleProfileRounds()`, the engine:

1. **Retrieves all courts** for the specified venue(s)
2. **Checks dateAvailability** for the scheduling date
3. **Calculates available time slots** considering:
   - Court start/end times
   - Existing scheduled matches
   - Court bookings
   - Average match duration (from scheduling policy)
4. **Assigns matches to courts and times** using the Garman formula
5. **Respects constraints** like recovery times and daily limits

### Venue Assignment

Matches can be assigned to venues without specific courts:

```ts
// Assign venue only (court TBD)
tournamentEngine.assignMatchUpVenue({
  matchUpId: matchUpId,
  drawId: drawId,
  venueId: venueId,
});

// Assign specific court
tournamentEngine.assignMatchUpCourt({
  matchUpId: matchUpId,
  drawId: drawId,
  courtId: courtId,
  courtDayDate: '2024-03-18',
});
```

This flexibility supports workflows where:

- **Pre-scheduling**: Assign dates/venues early
- **Day-of scheduling**: Assign specific courts on tournament day
- **Flexible assignments**: Move matches between courts as needed

---

## Multi-Venue Tournaments

Professional tournaments often use multiple venues. Use `isPrimary` to designate the main venue — its address will be surfaced as `tournamentAddress` in `getTournamentInfo()`:

```ts
// Main tournament venue (primary — address used as tournament address)
const mainVenue = tournamentEngine.addVenue({
  venue: {
    venueName: 'Tennis Stadium',
    venueAbbreviation: 'STAD',
    isPrimary: true,
    addresses: [{ addressLine1: '100 Centre Court Rd', city: 'London' }],
  },
});

// Practice venue
const practiceVenue = tournamentEngine.addVenue({
  venue: {
    venueName: 'Practice Courts',
    venueAbbreviation: 'PRAC',
  },
});

// Add courts to each venue
tournamentEngine.addCourts({
  venueId: mainVenue.venue.venueId,
  courtNames: ['Centre Court', 'Court 1', 'Court 2'],
  dateAvailability: [{ startTime: '09:00', endTime: '21:00' }],
});

tournamentEngine.addCourts({
  venueId: practiceVenue.venue.venueId,
  courtNames: ['Practice Court 1', 'Practice Court 2', 'Practice Court 3', 'Practice Court 4'],
  dateAvailability: [{ startTime: '09:00', endTime: '21:00' }],
});

// Scheduling across venues: early rounds at the practice venue, the final at the main stadium
const { matchUps: drawMatchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { drawIds: [drawId] } });
const earlyRoundMatchUpIds = drawMatchUps
  .filter((m) => m.roundNumber === 1 && m.matchUpStatus === 'TO_BE_PLAYED')
  .map((m) => m.matchUpId);
const finalsMatchUpIds = drawMatchUps.filter((m) => m.finishingRound === 1).map((m) => m.matchUpId);

tournamentEngine.scheduleMatchUps({
  venueIds: [practiceVenue.venue.venueId],
  scheduleDate: startDate,
  matchUpIds: earlyRoundMatchUpIds,
});

tournamentEngine.scheduleMatchUps({
  venueIds: [mainVenue.venue.venueId],
  scheduleDate: endDate,
  matchUpIds: finalsMatchUpIds,
});
```

**API Reference:** [addVenue](/docs/governors/venue-governor#addvenue),
[addCourts](/docs/governors/venue-governor#addcourts),
[scheduleMatchUps](/docs/governors/schedule-governor#schedulematchups)

---

## Linked Tournaments & Shared Venues {#linked-tournaments-shared-venues}

Multiple tournaments can share venues (common for professional circuits):

```ts
const { tournamentRecord: tournamentA } = mocksEngine.generateTournamentRecord({
  tournamentAttributes: { tournamentId: 'tournament-a' },
});
const { tournamentRecord: tournamentB } = mocksEngine.generateTournamentRecord({
  tournamentAttributes: { tournamentId: 'tournament-b' },
});

// Load both records, then link them: each record's linkedTournamentIds names both
competitionEngine.setState([tournamentA, tournamentB]);
competitionEngine.linkTournaments();

// competitionEngine adds the venue to every loaded tournament record
const { venue: sharedVenue } = competitionEngine.addVenue({
  venue: { venueName: 'Shared Tennis Complex' },
});

// The venue and its courts are now in both tournaments
// Scheduling engine prevents double-booking across tournaments
```

### Cross-Tournament Scheduling

The Garman scheduling algorithm considers matches from **all linked tournaments** when:

- Calculating available court time
- Detecting scheduling conflicts
- Optimizing court utilization

This ensures efficient use of shared facilities without conflicts.

---

## Court Attributes & Metadata

### Surface Types

Surface categories:

- `HARD` - Hard court (acrylic, concrete)
- `CLAY` - Clay court (red/green clay)
- `GRASS` - Grass court
- `CARPET` - Indoor carpet
- `ARTIFICIAL` - Synthetic surface

These are the `surfaceCategory` values; `surfaceType` is free text for the product or finish.

### Indoor and Outdoor

`indoorOutdoor` takes:

- `INDOOR` - Fully enclosed
- `OUTDOOR` - Open air
- `MIXED` - Both

### Lighting

Floodlit courts can host evening matches:

**API Reference:** [addVenue](/docs/governors/venue-governor#addvenue)

```ts
{
  courtName: 'Court 1',
  floodlit: true,
  dateAvailability: [
    {
      // Can schedule until 11 PM with lights
      startTime: '09:00',
      endTime: '23:00'
    }
  ]
}
```

### Online Resources

Link to court/venue information:

```ts
tournamentEngine.addVenue({
  venue: {
    venueName: 'National Tennis Center',
    onlineResources: [
      { resourceType: 'URL', resourceSubType: 'WEBSITE', identifier: 'https://example.com/venue' },
      { resourceType: 'URL', resourceSubType: 'DIRECTIONS', identifier: 'https://maps.example.com/venue' },
      { resourceType: 'URL', resourceSubType: 'PARKING', identifier: 'https://example.com/parking' },
    ],
  },
});
```

`resourceType` is one of `EMAIL`, `OTHER`, `SOCIAL_MEDIA`, `URL`; `resourceSubType` is free text.

---

## Best Practices

### Naming Conventions

- **Venues**: Use full names (`"Central Tennis Club"` not `"CTC"`)
- **Courts**: Use consistent naming (`"Court 1"`, `"Court 2"` or `"Court A"`, `"Court B"`)
- **Abbreviations**: Keep short (3-4 characters) for schedule displays

### Availability Setup

1. **Set default availability first** (no date specified)
2. **Override specific dates** as needed (finals day, holidays)
3. **Add bookings** for known reservations (maintenance, practice)
4. **Update dynamically** as tournament progresses (weather delays, court issues)

### Court Organization

- **Priority courts first**: Stadium/Centre courts at top of list
- **Group by surface**: Keep same surface types together
- **Indoor vs outdoor**: Separate indoor from outdoor for weather planning
- **Lighting indication**: Mark courts with lights (`floodlit: true`) for evening scheduling

### Multi-Venue Strategy

- **Main venue**: Feature courts, finals, marquee matches
- **Secondary venues**: Early rounds, qualifying
- **Practice venues**: Warm-up courts, player practice
- **Geographic proximity**: Consider travel time between venues

---

## Common Scenarios

### Weekend Tournament

```ts
const dateAvailability = [
  // Friday evening setup (after work)
  { date: '2024-03-22', startTime: '18:00', endTime: '23:00' },
  // Saturday (all day)
  { date: '2024-03-23', startTime: '08:00', endTime: '22:00' },
  // Sunday (morning/afternoon)
  { date: '2024-03-24', startTime: '09:00', endTime: '18:00' },
];
```

### Indoor/Outdoor Flexibility

```ts
// Outdoor courts (weather dependent)
tournamentEngine.addCourt({
  venueId,
  court: {
    courtName: 'Court 1',
    indoorOutdoor: 'OUTDOOR',
    dateAvailability: [{ startTime: '09:00', endTime: '20:00' }],
  },
});

// Indoor courts (backup for weather)
tournamentEngine.addCourt({
  venueId,
  court: {
    courtName: 'Indoor Court A',
    indoorOutdoor: 'INDOOR',
    dateAvailability: [{ startTime: '08:00', endTime: '23:00' }], // Extended hours
  },
});
```

### Championship Week

```ts
const dateAvailability = [
  // Qualifying (multiple courts, normal hours)
  { date: '2024-03-18', startTime: '10:00', endTime: '20:00' },
  // Main draw (longer days)
  { date: '2024-03-20', startTime: '09:00', endTime: '22:00' },
  // Finals day (prime time)
  {
    date: '2024-03-24',
    startTime: '12:00',
    endTime: '21:00',
    bookings: [{ startTime: '17:00', endTime: '17:30', bookingType: 'BLOCKED', notes: 'Opening ceremony for finals' }],
  },
];
```

---

## Retrieving Venue Information

```ts
// Get all venues
const { venues } = tournamentEngine.getVenuesAndCourts();

// Get specific venue with courts
const { venue } = tournamentEngine.findVenue({
  venueId: venueId,
});

// Get courts for a venue
const { courts } = tournamentEngine.getCourts({
  venueId: venueId,
});

// Get specific court
const { court } = tournamentEngine.publicFindCourt({
  courtId: courtId,
});

// Get matchUps scheduled on a court
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { courtIds: [courtId], scheduledDate: '2024-03-20' },
});
```

---

## Related Documentation

- **[Scheduling Overview](./scheduling-overview.mdx)** - Understanding scheduling workflows
- **[Scheduling Profile](./scheduling-profile.mdx)** - Multi-day schedule configuration
- **[Automated Scheduling](./automated-scheduling.md)** - How the scheduling algorithm works
- **[Venue Governor](/docs/governors/venue-governor)** - Complete API reference
