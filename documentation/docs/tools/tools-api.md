---
title: Tools API Reference
---

Complete reference of all utility functions available in the `tools` module.

```ts
import { tools } from 'competition-factory';
```

---

## Array Utilities

### unique

Extract unique values from an array.

```ts
const uniqueValues = tools.unique([1, 2, 2, 3, 3, 3]);
// Result: [1, 2, 3]

const uniqueRounds = tools.unique(matchUps.map((m) => m.roundNumber));
```

### intersection

Find common elements between two arrays.

```ts
const common = tools.intersection([1, 2, 3], [2, 3, 4]);
// Result: [2, 3]
```

### overlap

Check if two arrays have any overlapping elements.

```ts
const hasOverlap = tools.overlap([1, 2, 3], [3, 4, 5]);
// Result: true
```

### shuffleArray

Randomly shuffle array elements (non-destructive).

```ts
const shuffled = tools.shuffleArray([1, 2, 3, 4, 5]);
```

### randomMember

Select a random element from an array.

```ts
const randomItem = tools.randomMember(['A', 'B', 'C', 'D']);
```

### randomPop

Remove and return a random element from an array (destructive).

```ts
const arr = [1, 2, 3, 4, 5];
const item = tools.randomPop(arr); // Returns random item, modifies arr
```

### chunkArray

Split an array into chunks of specified size.

```ts
const chunks = tools.chunkArray([1, 2, 3, 4, 5, 6], 2);
// Result: [[1, 2], [3, 4], [5, 6]]
```

### chunkByNth

Distribute array elements into N chunks.

```ts
const chunks = tools.chunkByNth([1, 2, 3, 4, 5, 6], 3);
// Result: [[1, 4], [2, 5], [3, 6]]
```

### chunkSizeProfile

Split array by varying chunk sizes.

```ts
const chunks = tools.chunkSizeProfile([1, 2, 3, 4, 5, 6, 7], [2, 3, 2]);
// Result: [[1, 2], [3, 4, 5], [6, 7]]
```

### generateRange

Generate an array of numbers from start up to, but not including, end.

```ts
const range = tools.generateRange(1, 5);
// Result: [1, 2, 3, 4]
```

### instanceCount

Count occurrences of each value in an array.

```ts
const counts = tools.instanceCount(['A', 'B', 'A', 'C', 'B', 'A']);
// Result: { A: 3, B: 2, C: 1 }
```

### countValues

Group values by how many times each occurs (`groupValues` of `instanceCount`).

```ts
const grouped = tools.countValues([10, 20, 10, 30, 20]);
// Result: { 1: ['30'], 2: ['10', '20'] }
```

### groupValues

Group object values by keys.

```ts
const grouped = tools.groupValues({ a: 1, b: 2, c: 1 });
// Result: { 1: ['a', 'c'], 2: ['b'] }
```

### allNumeric

Check if all array elements are numeric.

```ts
const isAllNumeric = tools.allNumeric([1, 2, 3]); // true
const notAllNumeric = tools.allNumeric([1, 'a', 3]); // false
```

### noNumeric

Check if array contains no numeric values.

```ts
const noNumbers = tools.noNumeric(['a', 'b', 'c']); // true
```

### noNulls

Replace `null` with `undefined` in an array. Nothing is removed: the length is unchanged.

```ts
const clean = tools.noNulls([1, null, 2, undefined, 3]);
// Result: [1, undefined, 2, undefined, 3]
```

### occurrences

Count occurrences of a specific value in array.

```ts
const count = tools.occurrences('A', ['A', 'B', 'A', 'C']);
// Result: 2
```

### subSort

Sort a portion of an array (non-destructive).

```ts
const sorted = tools.subSort([5, 4, 3, 2, 1], 1, 3, (a, b) => a - b);
// Result: [5, 2, 3, 4, 1] (sorted indices 1-3)
```

---

## Object Utilities

### createMap

Create a lookup map from an array of objects.

```ts
const participants = [
  { participantId: 'id1', participantName: 'Player 1' },
  { participantId: 'id2', participantName: 'Player 2' },
];
const participantsMap = tools.createMap(participants, 'participantId');
// Result: { id1: { participantId: 'id1', ... }, id2: { ... } }
```

### hasAttributeValues

Create a filter function that checks for specific attribute values.

```ts
const isCompleted = tools.hasAttributeValues({ matchUpStatus: 'COMPLETED' });
const completedMatchUps = matchUps.filter(isCompleted);
```

### definedAttributes

Extract only the attributes that are neither `undefined` nor `null`.

```ts
const clean = tools.definedAttributes({
  a: 1,
  b: undefined,
  c: null,
  d: 2,
});
// Result: { a: 1, d: 2 }
```

### extractAttributes

Create an extractor function for specific object attributes.

```ts
const getName = tools.extractAttributes('participantName');
const names = participants.map(getName);
```

### undefinedToNull

Convert undefined values to null in an object.

```ts
const converted = tools.undefinedToNull({ a: 1, b: undefined });
// Result: { a: 1, b: null }
```

### generateHashCode

Generate a hash code from an object. Anything that is not an object (a string included) returns `undefined`.

```ts
const hash = tools.generateHashCode({ key: 'value' });
```

---

## Math & Validation

### isPowerOf2

Check if a number is a power of 2.

```ts
tools.isPowerOf2(8); // true
tools.isPowerOf2(16); // true
tools.isPowerOf2(12); // false
```

### nearestPowerOf2

Find the nearest power of 2 to a number.

```ts
tools.nearestPowerOf2(10); // 8
tools.nearestPowerOf2(20); // 16
```

### nextPowerOf2

Find the next power of 2 greater than or equal to a number.

```ts
tools.nextPowerOf2(10); // 16
tools.nextPowerOf2(16); // 16
```

### isConvertableInteger

Check if a value can be converted to an integer.

```ts
tools.isConvertableInteger('123'); // true
tools.isConvertableInteger('12.5'); // false
tools.isConvertableInteger('abc'); // false
```

### isNumeric

Check if a value is numeric.

```ts
tools.isNumeric(123); // true
tools.isNumeric('123'); // true
tools.isNumeric('abc'); // false
```

### isOdd

Check if a number is odd.

```ts
tools.isOdd(3); // true
tools.isOdd(4); // false
```

---

## Date & Time

Four different questions hide inside "a date", and answering the wrong one is the most common source
of off-by-an-hour and off-by-a-day bugs in competition data:

| Question                         | Module                                       | Example                                                    |
| -------------------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| Which calendar day?              | [`tools.plainDate`](#toolsplaindate)         | `2026-09-09` — the same day in Auckland and Los Angeles    |
| What time on the clock?          | [`tools.plainTime`](#toolsplaintime)         | `14:00` — not a moment until a day and a zone are supplied |
| Which actual moment, at a venue? | [`tools.zonedDateTime`](#toolszoneddatetime) | `2026-09-09` + `14:00` + `America/New_York`                |
| Which absolute instant?          | ISO strings with `Z`                         | `2026-09-09T18:00:00.000Z`                                 |

`tools.dateTime` predates that split and spans the first two. It is fully supported and its behaviour
is unchanged — it now re-exports from the intent modules, so there is exactly one implementation of
each helper — but **new code should reach for the module that names the intent**. A reader of
`plainDate.extractDate(x)` knows no zone was involved; a reader of `dateTime.extractDate(x)` has to go
and check.

The names are the [TC39 Temporal](https://tc39.es/proposal-temporal/docs/) ones on purpose. When
`Temporal.PlainDate` and `Temporal.PlainTime` are available on every runtime the factory supports,
these become one-for-one substitutions rather than a rename.

### The instant is required (`asOf`)

A clock is an input. Since 8.0.0 the date helpers below have no implicit "now": the caller passes the instant they
work from. Each throws a `RangeError` naming itself when the instant is missing (`undefined`, `null`, `''`) or
unreadable (an invalid `Date`, `NaN`, a string that is not a date). The message reads, for example, "timeToDate: asOf
is required (the date argument) and must be a readable date". In 7.x each fell back to the clock.

| Helper                                                | The instant                                             |
| ----------------------------------------------------- | ------------------------------------------------------- |
| `tools.dateTime.getUTCdateString(date)`               | `date`: a `Date`, epoch milliseconds or ISO date string |
| `tools.dateTime.timeUTC(date)`                        | `date`: a `Date`, epoch milliseconds or ISO date string |
| `tools.dateTime.offsetDate(date)`                     | `date`: a `Date`, epoch milliseconds or date string     |
| `tools.dateTime.offsetTime(date)`                     | `date`: a `Date`, epoch milliseconds or date string     |
| `tools.dateTime.timeToDate(time, date)`               | `date`: the day the time of day is placed on            |
| `tools.plainDate.weekdays(date, firstDayOfWeek?)`     | `date`: a `Date` or epoch milliseconds                  |
| `tools.plainDate.isDateInPast(dateString, asOf)`      | `asOf`: a `Date` or date string                         |
| `tools.generateTimeCode(index, asOf)`                 | `asOf`: a `Date` or date string                         |
| `tools.timeZone.getTimeZoneOffsetMinutes(zone, date)` | `date`: the instant whose offset is read                |

The three publishing checks in [`tools.publishing`](/docs/governors/publishing-governor#isembargoed) also require
`asOf`, but they never throw: with a missing or unreadable `asOf` an embargo counts as still in force, so whatever
has one is withheld. A detail without an embargo is unaffected.

To keep the 7.x answer, pass the competition clock, or a fixed instant to make the result reproducible:

```ts
const asOf = tools.competitionNow();
tools.plainDate.isDateInPast('2026-09-09', asOf);
tools.generateTimeCode(0, asOf);
tools.dateTime.timeToDate('14:00', asOf);
```

### tools.plainDate

A calendar day: no clock, no zone. Takes and returns ISO date strings (`YYYY-MM-DD`); `Date` appears
only as internal arithmetic.

```ts
import { tools } from 'competition-factory';

// The calendar day, whatever the instant was wearing
tools.plainDate.extractDate('2026-09-09T14:00:00+05:30'); // '2026-09-09'
tools.plainDate.extractDate('not-a-date'); // '' — never throws

tools.plainDate.generateDateRange('2026-09-09', '2026-09-12');
// ['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12']  (inclusive both ends)

tools.plainDate.addDays('2026-09-28', 5); // '2026-10-03'
tools.plainDate.addWeek('2026-09-09'); // '2026-09-16'
tools.plainDate.sameDay('2026-09-09T01:00', '2026-09-09T23:00'); // true
tools.plainDate.isISODateString('tomorrow'); // false
```

Also available: `formatDate`, `isValidDateString`, `dateStringDaysChange`, `getDateByWeek`,
`dateFromDay`, `subtractWeek`, `weekdays`, `isDateInPast`, `localizeDate`. `weekdays` and `isDateInPast` require
their instant; see [The instant is required](#the-instant-is-required-asof).

Nothing in `plainDate` resolves an offset. Anything that needs one belongs in
[`tools.zonedDateTime`](#toolszoneddatetime).

### tools.plainTime

A wall clock: no day, no zone. `14:00` is a `plainTime`; it is not a moment until a day and a zone are
supplied.

```ts
tools.plainTime.extractTime('2026-09-09T14:00'); // '14:00'
tools.plainTime.extractTime('2026-09-09'); // undefined — no clock to read

tools.plainTime.timeStringMinutes('14:30'); // 870 — minutes since midnight
tools.plainTime.dayMinutesToTimeString(870); // '14:30'
tools.plainTime.dayMinutesToTimeString(1500); // '01:00' — wraps rather than overflowing

tools.plainTime.convertTime('14:00'); // '2:00 PM'
tools.plainTime.convertTime('2:00 PM', true); // '14:00'
tools.plainTime.isTimeString('24:00'); // false — no wall clock shows that
```

Also available: `tidyTime`, `validTimeValue`, `splitTime`, `militaryTime`, `regularTime`, `timeSort`,
`HHMMSS`.

`timeSort` is a comparator, so pass it to `.sort()` rather than calling it directly:

```ts
['14:00', '09:30', '23:15'].sort(tools.plainTime.timeSort);
// ['09:30', '14:00', '23:15']
```

### dateTime

Object containing date/time utility functions. Spans the calendar-day and wall-clock intents; see the
table above for which module to prefer in new code. `getUTCdateString`, `timeUTC`, `offsetDate`, `offsetTime` and
`timeToDate` require their instant; see [The instant is required](#the-instant-is-required-asof).

```ts
// Get ISO date string
const scheduleObject = { scheduledDate: '2026-01-02', scheduledTime: '10:00' };
const isoDate = tools.dateTime.getIsoDateString(scheduleObject); // '2026-01-02T10:00'

// Format date
const formatted = tools.dateTime.formatDate(new Date(), '-', 'YMD');

// Add days to a date string (a Date object is not read: it returns 'NaN-NaN-NaN')
const future = tools.dateTime.addDays('2026-01-02', 7); // '2026-01-09'

// Get date range
const dates = tools.generateDateRange('2024-01-01', '2024-01-07');
```

### isValidEmbargoDate

Validate that a string is a valid ISO 8601 datetime **with** timezone context (`Z` or `±HH:MM`). Used internally by all publishing methods; also available for pre-validation.

```ts
import { tools } from 'competition-factory';

tools.dateTime.isValidEmbargoDate('2024-06-15T10:00:00Z'); // true
tools.dateTime.isValidEmbargoDate('2024-06-15T10:00:00+05:30'); // true
tools.dateTime.isValidEmbargoDate('2024-06-15T10:00:00'); // false — no timezone
tools.dateTime.isValidEmbargoDate('2024-06-15'); // false — date only
tools.dateTime.isValidEmbargoDate(42); // false — not a string

// Also available at the top level of tools
const { isValidEmbargoDate } = tools;
```

### generateDateRange

Generate an array of dates between start and end dates.

```ts
const dates = tools.generateDateRange('2024-01-01', '2024-01-05');
// Result: ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05']
```

### now

The engine's current instant as a `Date`: the configured clock if [`setClock`](#setclock) has fixed one, otherwise the
wall clock. Inside an engine call it is the instant that call captured as it began. Always a fresh `Date`. Outside an
engine call, a configured clock that throws or returns an invalid instant makes `now` throw.

```ts
const instant = tools.now();
```

### competitionNow

"Now" at the competition as a `Date`: the competition clock's instant when
[`setCompetitionClock`](#setcompetitionclock) has installed one (captured once per engine call), otherwise
exactly [`now`](#now). Used by the reads that decide against "now"; record stamps use `now`. Outside an engine call, a
provider that throws or returns an unusable instant makes `competitionNow` throw. See
[Clocks and Competition Time](/docs/concepts/competition-clock).

### setCompetitionClock

Installs the competition clock, `{ nowMs: () => number }`; no argument removes it. Process-wide. The same as
[`engine.setCompetitionClock`](../engines/engine-methods.md#setcompetitionclock).

### nowIso

The engine's current instant as an ISO 8601 string, the form every record timestamp takes.

```ts
const stamp = tools.nowIso(); // '2026-10-01T12:00:00.000Z'
```

### setClock

Fixes the clock that [`now`](#now) and [`nowIso`](#nowiso) read, and that every timestamp a mutation writes into a
record reads. Process-wide. Pass an ISO string, epoch milliseconds, a `Date`, or a function returning any of those; no
argument restores the wall clock. Returns `{ success }`, or `{ error: INVALID_DATE }` for an unparseable instant. The
same as [`engine.setClock`](../engines/engine-methods.md#setclock).

```ts
tools.setClock('2026-10-01T12:00:00.000Z'); // frozen
tools.setClock(); // wall clock
```

---

## Timezone

Zero-dependency timezone utilities built on `Intl.DateTimeFormat`. These functions handle DST transitions correctly and require no external libraries.

```ts
import { tools } from 'competition-factory';
// All functions are under tools.timeZone
```

### isValidIANATimeZone

Validate that a string is a recognized IANA timezone identifier.

```ts
tools.timeZone.isValidIANATimeZone('America/New_York'); // true
tools.timeZone.isValidIANATimeZone('Europe/London'); // true
tools.timeZone.isValidIANATimeZone('UTC'); // true
tools.timeZone.isValidIANATimeZone('Not/A/Zone'); // false
tools.timeZone.isValidIANATimeZone(''); // false
```

Used internally to validate `localTimeZone` when creating tournament records.

### getTimeZoneOffsetMinutes

Returns the UTC offset in minutes for a given IANA timezone at a specific instant. Positive values are east of UTC, negative values are west. The instant is required: a missing or unreadable `date` throws a `RangeError` (8.0.0; 7.x read the clock).

```ts
// Winter (EST = UTC-5)
tools.timeZone.getTimeZoneOffsetMinutes('America/New_York', new Date('2024-01-15T12:00:00Z'));
// Result: -300

// Summer (EDT = UTC-4)
tools.timeZone.getTimeZoneOffsetMinutes('America/New_York', new Date('2024-06-15T12:00:00Z'));
// Result: -240

const asOf = new Date('2024-06-15T12:00:00Z');
tools.timeZone.getTimeZoneOffsetMinutes('UTC', asOf); // 0
tools.timeZone.getTimeZoneOffsetMinutes('Asia/Kolkata', asOf); // 330 (UTC+5:30)

// An unrecognised or absent zone is `undefined` — never a substituted 0, and
// never the offset of whichever machine happens to be running.
tools.timeZone.getTimeZoneOffsetMinutes('Not/A/Zone', asOf); // undefined
tools.timeZone.getTimeZoneOffsetMinutes(undefined, asOf); // undefined

// A missing or unreadable instant throws.
expect(() => tools.timeZone.getTimeZoneOffsetMinutes('UTC')).toThrow(RangeError);
```

**Returns:** offset in minutes, or `undefined` when the zone is absent or unrecognised. **Throws:** `RangeError`
when `date` is missing or unreadable.

### wallClockToUTC

Convert a wall-clock date and time at a specific IANA timezone to a UTC ISO string. Handles DST transitions automatically.

```ts
// 3:00 AM Eastern in summer (EDT, UTC-4)
tools.timeZone.wallClockToUTC('2024-06-20', '03:00', 'America/New_York');
// Result: '2024-06-20T07:00:00.000Z'

// 3:00 AM Eastern in winter (EST, UTC-5)
tools.timeZone.wallClockToUTC('2024-01-15', '03:00', 'America/New_York');
// Result: '2024-01-15T08:00:00.000Z'

// Invalid timezone returns error
tools.timeZone.wallClockToUTC('2024-06-20', '03:00', 'Invalid/Zone');
// Result: { error: INVALID_TIME_ZONE }

// A malformed date and a malformed time are different errors
tools.timeZone.wallClockToUTC('not-a-date', '03:00', 'America/New_York');
// Result: { error: INVALID_DATE }
tools.timeZone.wallClockToUTC('2024-06-20', 'noon', 'America/New_York');
// Result: { error: INVALID_TIME }
```

| Parameter  | Type     | Description                            |
| ---------- | -------- | -------------------------------------- |
| `date`     | `string` | Wall-clock date in `YYYY-MM-DD` format |
| `time`     | `string` | Wall-clock time in `HH:MM` format      |
| `timeZone` | `string` | IANA timezone identifier               |

**Returns:** UTC ISO string (ending in `Z`), or `{ error }` carrying `INVALID_TIME_ZONE`,
`INVALID_DATE` or `INVALID_TIME`.

### utcToWallClock

Convert a UTC ISO string to wall-clock date and time in a specific timezone.

```ts
tools.timeZone.utcToWallClock('2024-06-20T07:00:00.000Z', 'America/New_York');
// Result: { date: '2024-06-20', time: '03:00' }

// Handles day boundaries
tools.timeZone.utcToWallClock('2024-06-21T03:00:00.000Z', 'America/New_York');
// Result: { date: '2024-06-20', time: '23:00' }

// Invalid timezone returns error
tools.timeZone.utcToWallClock('2024-06-20T07:00:00.000Z', 'Invalid/Zone');
// Result: { error: INVALID_TIME_ZONE }

// An unparseable instant is refused rather than throwing
tools.timeZone.utcToWallClock('garbage', 'America/New_York');
// Result: { error: INVALID_DATE }
```

| Parameter  | Type     | Description                  |
| ---------- | -------- | ---------------------------- |
| `utcIso`   | `string` | UTC ISO 8601 datetime string |
| `timeZone` | `string` | IANA timezone identifier     |

**Returns:** `{ date: string, time: string }`, or `{ error }` carrying `INVALID_TIME_ZONE`
or `INVALID_DATE`.

### toEmbargoUTC

Convenience wrapper that converts a wall-clock date/time at a timezone to a validated UTC embargo string. The result is guaranteed to pass `isValidEmbargoDate()` and can be passed directly to `publishEvent`, `publishOrderOfPlay`, or `publishParticipants`.

```ts
const embargo = tools.timeZone.toEmbargoUTC('2024-06-15', '08:00', 'America/New_York');
// Result: '2024-06-15T12:00:00.000Z'

// Use directly in publishing
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: { publishingDetail: { published: true, embargo } },
  },
});
```

| Parameter  | Type     | Description                            |
| ---------- | -------- | -------------------------------------- |
| `date`     | `string` | Wall-clock date in `YYYY-MM-DD` format |
| `time`     | `string` | Wall-clock time in `HH:MM` format      |
| `timeZone` | `string` | IANA timezone identifier               |

**Returns:** UTC ISO string (ending in `Z`), or `{ error }` carrying `INVALID_TIME_ZONE`,
`INVALID_DATE` or `INVALID_TIME`.

---

## tools.zonedDateTime

`tools.timeZone` is a thin adapter; `tools.zonedDateTime` is the implementation beneath it and the
zoned member of the calendar-intent set (`plainDate`, `plainTime`, `zonedDateTime`). Reach for it when
you need the raw epoch-millisecond form, or when you need to know **which frame** a conversion used.

```ts
import { tools } from 'competition-factory';

// Which frame did this conversion actually use?
tools.zonedDateTime.zonedWallClockToMs({ date: '2026-07-15', time: '09:00', timeZone: 'America/New_York' });
// { ms: 1784120400000, source: 'zone' }

// No zone: the caller's own offset frame, and it says so.
tools.zonedDateTime.zonedWallClockToMs({ date: '2026-07-15', time: '09:00', utcOffsetMinutes: -240 });
// { ms: 1784120400000, source: 'offset' }

// A zone the system cannot honour is REFUSED, not silently replaced.
tools.zonedDateTime.zonedWallClockToMs({
  date: '2026-07-15',
  time: '09:00',
  utcOffsetMinutes: -240,
  timeZone: 'Not/AZone',
});
// null

tools.zonedDateTime.zonedParts({ ms: 1784120400000, timeZone: 'America/New_York' });
// { date: '2026-07-15', time: '09:00', source: 'zone' }

tools.zonedDateTime.offsetMinutesAt(1784120400000, 'America/New_York'); // -240
tools.zonedDateTime.isZone('America/New_York'); // true — cached, so repeat checks are free
```

### The frame rule

| `timeZone`            | result                                      | `source`   |
| --------------------- | ------------------------------------------- | ---------- |
| absent                | the caller's `utcOffsetMinutes` (default 0) | `'offset'` |
| present, unrecognised | `null` — refused                            | —          |
| present, recognised   | resolved **per instant**, DST-correct       | `'zone'`   |

A caller that supplies no zone has declared its own frame, which is legitimate — most tournaments
carry no zone. A caller that supplies a zone the system cannot honour has made a config error;
substituting a different frame turns a 90-minute recovery figure into a 330-minute one that still
reads as measured. `source` is returned so the difference is visible in the value rather than assumed.

---

## ID & Code Generation

### UUID

Generate a unique identifier.

```ts
const id = tools.UUID();
// Result: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'

const prefixed = tools.UUID('PREFIX');
// Result: 'PREFIX_a1b2c3d4e5f67890abcdef1234567890'
```

Drawn from [`randomSource`](#randomsource), or from the `random` function passed as the second argument. An id that the
same stream has already minted is refused: `UUID` throws an error starting `DEGENERATE_RANDOM_SOURCE`, because only a
source that repeats can produce one (see
[a source that repeats is refused](../concepts/randomness.md#a-source-that-repeats-is-refused)).

### UUIDS

Generate multiple unique identifiers at once.

```ts
const ids = tools.UUIDS(3);
// Result: ['uuid1', 'uuid2', 'uuid3']

const prefixedIds = tools.UUIDS(3, 'MATCHUP');
```

### generateTimeCode

Generate a six-character code from the instant `asOf`, shifted by `index` hours. `asOf` is required: a missing or
unreadable `asOf` throws a `RangeError` (8.0.0; 7.x read the clock).

```ts
const asOf = tools.competitionNow();
const code = tools.generateTimeCode(0, asOf);
const indexedCode = tools.generateTimeCode(5, asOf);
```

### createSeededRandom

Create a seeded random function (mulberry32) returning numbers in `[0, 1)`. The same seed always yields the same
stream. The function carries its `seed`, and `state()` returns its current internal state, so
`createSeededRandom(rng.state())` continues the stream.

```ts
const rng = tools.createSeededRandom(7);
const value = rng(); // same value for seed 7, every run
```

### randomSource

The function the engine draws randomness from right now: the configured source if [`setRandomSource`](#setrandomsource)
has set one, otherwise `Math.random`.

```ts
const random = tools.randomSource();
const value = random();
```

### setRandomSource

Sets the engine's process-wide source of randomness, which `UUID` and every placement or generation step read. Pass a
seed (a finite number, for a seeded mulberry32) or a `() => number`; no argument restores `Math.random`. A function is
checked at every draw, and a value outside `[0, 1)` throws `DEGENERATE_RANDOM_SOURCE`. A call's own
`random` parameter still takes precedence. Returns `{ success }`, or `{ error: INVALID_VALUES }` for anything else. The
same as [`engine.setRandomSource`](../engines/engine-methods.md#setrandomsource).

```ts
tools.setRandomSource(7);
tools.setRandomSource(); // back to Math.random
```

---

## Sorting

### numericSort

Numeric sort comparator function.

```ts
const sorted = [10, 2, 5, 1].sort(tools.numericSort);
// Result: [1, 2, 5, 10]
```

### matchUpSort

Sort matchUps by stage, stageSequence, roundNumber and roundPosition. It reads no schedule: use `matchUpScheduleSort` for that.

```ts
const sorted = matchUps.sort(tools.matchUpSort);
```

### matchUpScheduleSort

Sort matchUps by schedule time.

```ts
const sorted = matchUps.sort(tools.matchUpScheduleSort);
```

### matchUpChronologicalSort

Sort matchUps by `(scheduledDate, scheduledTime)`. The comparator returns 0
whenever either matchUp lacks the relevant field, so a stable sort preserves
input order for mixed-or-unscheduled inputs. Use this when the caller has
already pre-sorted by the canonical `matchUpSort` order and only wants
chronological refinement layered on top (e.g. Garman → Pro hand-off).

```ts
const sorted = matchUps.sort(tools.matchUpChronologicalSort);
```

### structureSort

Sort draw structures by stage, size, and sequence. See [dedicated page](./structure-sort.md). Since 7.7.0
the `deprioritizeCompleted` option works: a round robin container is read through its groups, and a
matchUp that will never be played (a BYE, as well as ABANDONED, CANCELLED and DEAD_RUBBER) counts as done.

```ts
const sorted = drawDefinition.structures.sort(tools.structureSort);
```

---

## Data Transformation

### makeDeepCopy

Create a deep copy of a JSON object. See [dedicated page](./make-deep-copy.md).

```ts
const copy = tools.makeDeepCopy(tournamentRecord);
const copyWithExtensions = tools.makeDeepCopy(tournamentRecord, true); // Flatten extensions
```

### JSON2CSV

Convert JSON array to CSV format. See [dedicated page](./json-to-csv.mdx).

```ts
const arrayOfObjects = [
  { id: 1, name: 'Ada', score: '6-1 6-1' },
  { id: 2, name: 'Grace', score: '6-4 7-5' },
];
const csv = tools.JSON2CSV(arrayOfObjects, {
  columnAccessors: ['id', 'name', 'score'],
  columnMap: { id: 'ID', name: 'Name', score: 'Score' },
});
```

### flattenJSON

Flatten a nested JSON object.

```ts
const flat = tools.flattenJSON(
  {
    a: { b: { c: 1 } },
  },
  '.',
);
// Result: { 'a.b.c': 1 }
```

### attributeFilter

Copy only the attributes a template names. It returns an object, not a filter function: `source` is the object to
read and `template` names the attributes to keep (nested objects keep their own named attributes). Without a
`template`, `source` itself is returned.

```ts
const summary = tools.attributeFilter({
  source: matchUp,
  template: { matchUpId: true, roundNumber: true, sides: { sideNumber: true } },
});
// Result: { matchUpId, roundNumber, sides: [{ sideNumber: 1 }, { sideNumber: 2 }] }
```

### canonicalJson

The canonical JSON text of a value per RFC 8785 (JSON Canonicalization Scheme): object keys sorted, no whitespace,
numbers and strings serialised as `JSON.stringify` does. Two values with the same content produce the same bytes. An
`undefined` property is omitted and `toJSON` is honoured, as with `JSON.stringify`. Throws for a value with no JSON form
at the top level (`undefined`, a function, a symbol), and for a non-finite number or a bigint anywhere.

```ts
const text = tools.canonicalJson({ b: 1, a: [true, null] });
// Result: '{"a":[true,null],"b":1}'
```

### canonicalizeJsonText

Parse JSON text and re-serialise it with [`canonicalJson`](#canonicaljson): the canonical form of any JSON text.

```ts
const text = tools.canonicalizeJsonText('{ "b": 1, "a": 2 }');
// Result: '{"a":2,"b":1}'
```

---

## String Utilities

### constantToString

Convert a constant-case string to readable format.

```ts
const readable = tools.constantToString('SINGLE_ELIMINATION');
// Result: 'Single Elimination'
```

---

## Tournament Utilities

### dehydrateMatchUps

Return every matchUp in a tournament record to its **stored** shape, in place. Use it on a record assembled from
query output — `getEventData`, `allTournamentMatchUps({ inContext: true })`, a public API payload — before saving it.

```ts
const { success } = tools.dehydrateMatchUps({ tournamentRecord });

// a record assembled from query output that no longer marks its matchUps `hasContext`
tools.dehydrateMatchUps({ tournamentRecord, hydrated: true });
```

Queries **hydrate** matchUps: they copy event, draw and structure context onto each one, resolve each side's
participant (in a TEAM event, also the side's team), and give a collection matchUp its tie's draw positions and round.
In a TEAM event that is repeated for every collection matchUp on every side, so a hydrated TEAM record can be several
times the size of the stored one. Dehydration removes exactly what hydration adds:

- attributes a stored matchUp never has (`eventName`, `drawId`, `structureId`, `stage`, `hasContext`, …) are removed,
  inside `tieMatchUps` too;
- a side's `participant` and `teamParticipant` are removed; its `participantId` is removed only where the record can
  derive it again — from the structure's `positionAssignments`, or from the tie's `lineUp` for a collection matchUp;
- on a hydrated matchUp, values equal to what it would inherit (`matchUpFormat`, an individual matchUp's
  `matchUpType`, a tie's `tieFormat`) and derived schedule details (venue and court names, timing estimates) are
  removed, as are placeholder sides on unplayed matchUps;
- everything stored is kept — `timeItems`, `notes`, `extensions`, `checkIns`, the stored `schedule`, a stored
  `roundName`.

It is idempotent, and a record that is already in stored shape is returned unchanged.

`tools.buildFromSources` applies it to every record it builds.

### removeNonTeamTieFormats

Return a copy of a tournament record without the tieFormats a 7.x write left on its non-TEAM events, draw definitions
and structures. 8.0.0 refuses to generate over such a tieFormat (`INVALID_TIE_FORMAT`, with `context.location`
naming the event, draw definition or structure that holds it), so clean a stored record once before generating on it.

```ts
const { tournamentRecord: cleaned, removed } = tools.removeNonTeamTieFormats({ tournamentRecord });
// removed: [{ eventId }, { eventId, drawId }, { eventId, drawId, structureId }, ...]
```

- It removes `tieFormat` and `tieFormatId` from every event whose `eventType` is not TEAM, from its draw definitions and
  from their structures (nested included), and from a draw whose `matchUpType` is not TEAM. It also removes such an
  event's `tieFormats` list.
- TEAM events, their draws and their tie formats (`tieFormats` included) are left as they are. MatchUps are not
  changed: a draw whose matchUps hold `tieMatchUps` stays a draw that `addDrawDefinition` refuses for a non-TEAM event.
- It returns a copy and never changes the record passed in. `removed` lists where each was, one entry per event, draw
  definition or structure.

### firstClassOrExtension

Read an attribute that 5.0.0 promoted from an extension to a first-class field, whatever mode the record was written
in: the first-class value when it is defined, otherwise the legacy extension's value. It is the read every engine
query makes; use it only where no engine method returns the attribute. See
[Migrating to 5.0.0](/docs/migration-5.0.0#mode-agnostic-read-helper).

```ts
const flightProfile = tools.firstClassOrExtension({
  element: event,
  attribute: 'flightProfile', // the first-class field
  name: 'flightProfile', // the legacy extension name
});
```

### visualizeScheduledMatchUps

Generate color-coded console output of match schedule.

```ts
tools.visualizeScheduledMatchUps({
  scheduledMatchUps: matchUps,
  showGlobalLogs: true,
});
```

### parseScoreString

Use `tools.scoring.parseScoreString(scoreString, options)` to read a score in side order. The default returns the same set array as `scoreGovernor.parseScoreString({ scoreString, matchUpFormat })`. Pass `strict: true` to require a format, consume every token and check each set as a finished set under that format. A score may contain only the sets finished so far.

```ts
import { tools } from 'competition-factory';

const options = { matchUpFormat: 'SET3-S:6/TB7-F:TB10', strict: true };
const sets = tools.scoring.parseScoreString('6-4 6(5)-7 [10-8]', options);
const refusal = tools.scoring.parseScoreString('7-3', options);
// result.error -> INVALID_SCORE
// refusal.reason === 'INVALID_SET_SCORE', refusal.setNumber === 1
```

Separate sets with whitespace. Write games as `6-4`, a set tiebreak as `7-6(5)`, `6(5)-7` or `7-6[7-5]`, and a tiebreak-only set as `[10-8]`. A format that permits an implicit tiebreak also accepts `7-6`. Match-status words belong outside the score string.

On refusal, `error.code` is the factory error code, `reason` identifies the category, and `info` explains the rule. A token or set refusal includes its one-based `setNumber`.

| Reason                 | Error code                   | Meaning                                                                                  |
| ---------------------- | ---------------------------- | ---------------------------------------------------------------------------------------- |
| `FORMAT_REQUIRED`      | `ERR_MISSING_MATCHUP_FORMAT` | Strict mode requires an explicit format.                                                 |
| `INVALID_FORMAT`       | `ERR_INVALID_MATCHUP_FORMAT` | The format code cannot be read.                                                          |
| `INVALID_SYNTAX`       | `ERR_INVALID_SCORE`          | A token is missing, malformed, ambiguous or outside the safe integer range.              |
| `INVALID_SET_SCORE`    | `ERR_INVALID_SCORE`          | The set failed `validateSetScore`. The validator's message is in `info`.                 |
| `INVALID_SET_SEQUENCE` | `ERR_INVALID_SCORE`          | The format disallows this many sets, a set after the decision or this aggregate decider. |

---

## Reads of Data You Hold

These domain tools read only the params they are passed and leave them unchanged. Each except
`tools.standings.validateTallyPolicy` is also an engine method, where the engine supplies the loaded tournament record;
`validateTallyPolicy` has no engine route.

### tools.matchUps.getMatchUpContextIds

The `drawId`, `eventId`, `structureId` and `tournamentId` of the matchUp with `matchUpId`, found in in-context
`matchUps` you hold. See [getMatchUpContextIds](/docs/implementation/records/getMatchUpContextIds).

```ts
import { tools } from 'competition-factory';

const { drawId, eventId, structureId, tournamentId } = tools.matchUps.getMatchUpContextIds({ matchUps, matchUpId });
```

### tools.matchUps.getMatchUpsToSchedule

The matchUps of `orderedMatchUpIds`, in that order, that are still to be scheduled: complete matchUps, matchUps with a
BYE side and matchUps already timed are left out. With `matchUpNotBeforeTimes`, `matchUpMap` groups them by tournament
and draw. See [getMatchUpsToSchedule](/docs/implementation/scheduling/getMatchUpsToSchedule).

```ts
const orderedMatchUpIds = matchUps.map((matchUp) => matchUp.matchUpId); // your scheduling order
const { matchUpsToSchedule, matchUpMap } = tools.matchUps.getMatchUpsToSchedule({ matchUps, orderedMatchUpIds });
```

### tools.entries.getEffectiveRegistrationProfile

The registration facts that apply to an event: the event's `registrationProfile` merged over the tournament's, field by
field. See [getEffectiveRegistrationProfile](/docs/implementation/records/getEffectiveRegistrationProfile).

```ts
const { entriesClose, entryUrl } = tools.entries.getEffectiveRegistrationProfile({ event, tournamentRecord });
```

### tools.entries.getEventEntryFees

The entry fees that apply to an event, most specific selector first. See
[getEventEntryFees](/docs/implementation/records/getEventEntryFees).

```ts
const fees = tools.entries.getEventEntryFees({ event, tournamentRecord });
```

### tools.standings.validateTallyPolicy

Checks a round robin tally policy against the rules that `attachPolicies` and `validateSeason` apply when a policy is
saved, so you can check one before saving it. Returns `{ valid: true }`, or `INVALID_VALUES` with every failing rule
in `context.errors`. See [Validation](/docs/policies/roundRobinTallyPolicy#validation).

```ts
import { tools } from 'competition-factory';

const tallyPolicy = { groupOrderKey: 'matchUpsWon', tallyDirectives: [{ attribute: 'matchUpsPct' }] };
const { valid, error, context } = tools.standings.validateTallyPolicy({ tallyPolicy });
```

---

## Draw Links

How a link in `drawDefinition.links` TRAVERSES: by finishing position or by round. Ask these instead of comparing `linkType`: out of a round robin, a link labelled `POSITION` or `WINNER` traverses by `finishingPositions`, and only the source structure can tell a round robin's `WINNER` link from an elimination one. Pass the draw; without it a `WINNER` link is read as a round link. See [Rounds and finishing positions](/docs/concepts/draw-links#rounds-and-finishing-positions-how-a-link-traverses).

### traversesByFinishingPosition

True for a `POSITION` link, and for a `WINNER` link out of a round robin (a `CONTAINER`) that names `source.finishingPositions`.

```ts
// a link of drawDefinition.links: here the group finishers of a round robin feed a playoff
const link = {
  linkType: 'POSITION',
  source: { structureId: 'round-robin', finishingPositions: [1] },
  target: { structureId: 'playoff', roundNumber: 1, feedProfile: 'DRAW' },
};
const groupFinishersCross = tools.traversesByFinishingPosition(link, drawDefinition);
```

### traversesByRound

True for a `WINNER` or `LOSER` link that carries the winners or losers of a round: every one that is not the above.

```ts
// a link of drawDefinition.links: here the first-round losers of the main structure feed a consolation
const link = {
  linkType: 'LOSER',
  source: { structureId: 'main', roundNumber: 1 },
  target: { structureId: 'consolation', roundNumber: 1, feedProfile: 'TOP_DOWN' },
};
const roundCrosses = tools.traversesByRound(link, drawDefinition);
```

### isRoundWinnerLink

True for a `WINNER` link that traverses by round: what match-by-match advancement follows.

```ts
// a link of drawDefinition.links: here the round-two winners of a qualifying structure feed the main draw
const link = {
  linkType: 'WINNER',
  source: { structureId: 'qualifying', roundNumber: 2 },
  target: { structureId: 'main', roundNumber: 1, feedProfile: 'DRAW' },
};
const advancesRoundWinners = tools.isRoundWinnerLink(link, drawDefinition);
```

### positionTargets

Where a matchUp's winner, loser and bye go: the target matchUps and the `drawPosition` each takes there. It is the
engine's own progression geometry — what `setMatchUpStatus` follows — for a tool that must place a participant its
source left out, such as a loser who declined a consolation and was recorded as a bye.

It reads a `drawDefinition` and the draw's in-context matchUps that the caller holds, rather than engine state.

```ts
const { matchUps: inContextDrawMatchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
const { targetMatchUps, targetLinks, error } = tools.positionTargets({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpId,
});
// targetMatchUps.loserMatchUp — the matchUp the loser feeds; targetMatchUps.loserTargetDrawPosition — the position
```

The targets are copies unless `asReferences: true` is passed. A malformed round link (a `WINNER` or `LOSER` link with
no source round) is returned as `error`.

---

## Mutation Footprints

For a storage layer that keeps a tournament in parts (a shell, one row per drawDefinition, one row per participant)
rather than as one document. Both are pure: they read their arguments, never engine state, so a server calls them
before it has loaded anything. Storing a record whole needs neither, and nothing in the engine changes when they are
not used.

### getMutationFootprint

What part of a record an executionQueue reads and may write: the union of its methods' footprints.

```ts
const outcome = { winningSide: 1, scoreString: '6-3 6-4' };
const footprint = tools.getMutationFootprint({
  methods: [{ method: 'setMatchUpStatus', params: { drawId, matchUpId, outcome } }],
});
// { tournament: false, shards: ['shell', 'draw', 'drawParticipants'], drawIds: [drawId], eventIds: [], wholeRecordMethods: [] }
```

The shards are:

| Shard              | What it holds                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| `shell`            | The tournament without its participants, and its events without their drawDefinitions. Always present. |
| `draw`             | The drawDefinitions named in `drawIds`.                                                                |
| `drawParticipants` | The participants those draws reference, with their individuals and groupings.                          |
| `eventDraws`       | Every drawDefinition of the events named in `eventIds`.                                                |
| `participants`     | Every participant.                                                                                     |
| `tournament`       | The whole record.                                                                                      |

`tournament: true` means load the whole record. That is the answer for a method with no declared footprint, for one
whose params leave its scope open (a `matchUpId` without its `drawId`), and for an empty queue; `wholeRecordMethods`
names the methods responsible. A footprint depends on params as well as the method: `entryStatus: WITHDRAWN` on
`removeDrawPositionAssignment` widens it to the event's draws and every participant, and a schedule
write that names a date, court or court order widens it to the whole record: to find a free row for the matchUp it
writes, it reads every matchUp on that court that day, in any draw.

Score entry includes `drawParticipants`: before it gives a TEAM collection line a winner, the outcome pipeline asks
whether the line's own sides hold a participant. The `outcomePipeline` option of 7.x is removed in 8.0.0: given a
value, the call returns `METHOD_REMOVED` naming it. In 7.x a call without it answered with the wider v1 footprint
(`participants`).

`bulkMatchUpStatusUpdate` is score entry in every draw its outcomes name, however many draws and events that spans.
An outcome without a `drawId` needs the whole record, and so do outcomes from more than one tournament, unless the
footprint is asked for one tournament at a time (below).

With several tournaments loaded, pass `tournamentId` to get that tournament's part of the queue, once per tournament:

```ts
const methods = [{ method: 'setMatchUpStatus', params: { tournamentId, drawId, matchUpId } }];
const tournamentIds = [tournamentId, 'another-tournament'];
const activeTournamentId = tournamentId;

const footprints = Object.fromEntries(
  tournamentIds.map((tournamentId) => [
    tournamentId,
    tools.getMutationFootprint({ methods, tournamentId, activeTournamentId }),
  ]),
);
```

A declared method runs against `params.tournamentId`, else `activeTournamentId`; asked for any other tournament it needs
only that tournament's shell. `bulkMatchUpStatusUpdate` needs, in each tournament, the draws of that tournament's
outcomes. A method whose tournament cannot be named is answered as if it ran against the one asked about, and a method
with no declared footprint needs every record whole. In partial-record mode, mark each record with its own footprint
(`engine.loadedFootprint(footprint, tournamentId)`): every marked record is checked, not only the active one.

`addMatchUpOfficial` is the matchUp's draw and every participant: officials are participants, and the
conflict-of-interest gate reads their groupings. `applyLineUps` needs `eventId` as well as `drawId`: one player, one
team, per event reads the rosters among the participants and the lineUps of every draw of the event, and a doubles pair
the lineUp names is created among the participants.

Declared today: `setMatchUpStatus`, `bulkMatchUpStatusUpdate`, `applyLineUps`, `addMatchUpOfficial`, `assignDrawPosition`, `assignDrawPositionBye`, `removeDrawPositionAssignment`, the
matchUp schedule methods (`addMatchUpScheduleItems`, `addMatchUpScheduledDate`, `addMatchUpScheduledTime`,
`addMatchUpCourtOrder`, the start, end, stop and resume times, `assignMatchUpCourt`, `assignMatchUpVenue`),
the check-in methods (`checkInParticipant`, `checkOutParticipant`, `toggleParticipantCheckInState`,
`setParticipantCheckInState`), `setMatchUpFormat`, and the publishing methods below. Every other method needs the
whole record.

The check-in methods are the matchUp's draw and the participants it references: each resolves the matchUp in context
and finds the participant among its sides.

Publishing writes publish state onto the tournament or one event, both in the shell:

| Method                                                                                                                                           | Footprint                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `publishOrderOfPlay`, `unPublishOrderOfPlay`, `publishParticipants`, `unPublishParticipants`, `publishTournamentInfo`, `unPublishTournamentInfo` | the shell                                                                                |
| `unPublishEvent`, `publishEventSeeding`, `unPublishEventSeeding`                                                                                 | the shell, given `eventId`; with a `drawId`, that draw too                               |
| `setEventDisplay`                                                                                                                                | the shell and every draw of `eventId`: its `MODIFY_EVENT` notice carries the event whole |
| `publishEvent`                                                                                                                                   | the whole record                                                                         |

An unpublish asks whether anything else is still published, to announce `UNPUBLISH_TOURNAMENT`. That reads every
event's publish state, which lives on the event in the shell, not on its draws. `publishEvent` stays whole: it reads
every draw of its event, and its `PUBLISH_EVENT` notice, built whenever the topic has a subscriber, carries event data
that lists every event of the tournament with its count of draws. A footprint cannot see who subscribes.

### reduceRecordToFootprint

The partial record a footprint names, as one record the engine can load: a copy of the shell with only the footprint's
drawDefinitions (inside their own events) and participants.

```ts
const footprint = tools.getMutationFootprint({
  methods: [{ method: 'setMatchUpStatus', params: { drawId, matchUpId } }],
});
const partial = tools.reduceRecordToFootprint({ tournamentRecord, footprint });
```

---

## Query Footprints

### getQueryFootprint

An additive query-load planner using the same shard shape, reducer and engine guard as mutation footprints. It
calls no engine and makes no action decisions. The server still invokes the canonical factory query on loaded state.

```ts
const params = { eventId, drawId, matchUpId };
const footprint = tools.getQueryFootprint({ methods: [{ method: 'matchUpActions', params }] });
// { tournament: false, shards: ['shell', 'draw', 'eventDraws', 'participants'],
//   drawIds: [drawId], eventIds: [eventId], wholeRecordMethods: [] }
const partial = tools.reduceRecordToFootprint({ tournamentRecord, footprint });
tournamentEngine.setState(partial);
tournamentEngine.loadedFootprint(footprint); // mark the state object AFTER setState
const result = tournamentEngine.matchUpActions(params);
```

`allDrawMatchUps` needs a `drawId`: the shell, that draw and **every tournament participant**. In context its matchUps'
sides are hydrated from the participants, and its `groupInfo` names every team any participant is on, not only the
teams of the draw's own players, so the draw's referenced participants (`drawParticipants`) are not enough.

Declared queries: `allDrawMatchUps`, `matchUpActions` and `positionActions`. The two action queries each need nonempty `eventId` and `drawId`: the shell,
its target draw, **every draw of that event and every tournament participant**. Alternates, other flights,
qualifiers, pairs and team line-ups need more context than the target match alone. This intentionally conservative
first declaration does not claim a minimal load. The guard also checks that the target draw belongs to the named
event. Supplying an unrelated event does not satisfy its context requirement.

Unknown queries, mutation names, missing scope and empty batches require the whole record; `wholeRecordMethods`
names responsible methods. Several queries union their requirements. For several tournaments, pass `tournamentId`
and `activeTournamentId` as with `getMutationFootprint`, and mark each installed record separately.

The reducer above demonstrates correctness with an already loaded record; it does **not** implement selective
physical storage reads. A sharded loader must obtain a consistent snapshot and truthfully declare completeness of
event draws and participants. Use the engine wrapper: calling a governor function directly bypasses its guard.
Whole-record deployments need no mark and keep existing behavior.

A footprint is neither authorization nor a wire contract. A server must separately restrict allowed query names
and parameters, verify the caller's current grant, and minimize results to audience-allowed fields. Never accept a
client-supplied `tournamentRecord`, `drawDefinition`, participant pool or loaded-footprint assertion as trusted state.
The raw action query can include participant records; do not send it to a thin client without server-side minimization.

---

## Not in tools Module

The following functions are available through **governors**, not the tools module:

### From queryGovernor

```ts
import { queryGovernor } from 'competition-factory';

// Find extension by name
const { extension } = queryGovernor.findExtension({ element: tournamentRecord, name: 'flightProfile' });

// Get time item: a participant's WTN ranking, recorded first
tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: { scaleType: 'RANKING', eventType: 'SINGLES', scaleName: 'WTN', scaleValue: 12 },
});
const { participant } = tournamentEngine.findParticipant({ participantId });
const { timeItem } = queryGovernor.getTimeItem({ element: participant, itemType: 'SCALE.RANKING.SINGLES.WTN' });
```

## Also on governors

These two are in the tools module, and their governor copies remain:

### calculateWinCriteria

`tools.formats.calculateWinCriteria`, also `matchUpGovernor.calculateWinCriteria`.

```ts
import { tools } from 'competition-factory';

// Calculate win criteria for tieFormats
const collectionDefinitions = [{ collectionId: 'singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 }];
const { valueGoal } = tools.formats.calculateWinCriteria({ collectionDefinitions });
```

### checkScoreHasValue

`tools.scoring.checkScoreHasValue`, also `scoreGovernor.checkScoreHasValue`.

```ts
import { tools } from 'competition-factory';

// Check if score has value
const hasValue = tools.scoring.checkScoreHasValue({ matchUp });
```

---

## See Also

- **[makeDeepCopy](./make-deep-copy.md)** - Detailed deep copy documentation
- **[JSON2CSV](./json-to-csv.mdx)** - CSV conversion examples
- **[structureSort](./structure-sort.md)** - Structure sorting modes
- **[Tools Overview](./tools-overview.md)** - Overview of all tools

---
