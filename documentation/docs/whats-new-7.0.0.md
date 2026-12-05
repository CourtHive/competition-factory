---
title: 7.0 and the 7.x Journey
---

# 7.0 and the 7.x Journey

This page summarises what the 7.x releases added, for anyone moving to 8.0 from an older release. Each area
links to the page that describes how it works now.

- **Coming from 6.x?** Follow the [6.x to 7.0.0 migration guide](./migration-7.0.0.md) first.
- **Coming from any 7.x release?** Follow [Migration to 8.0.0](./migration-8.0.0.md). 7.51.0 is the final
  release of `tods-competition-factory`; the factory continues as
  [`competition-factory`](https://www.npmjs.com/package/competition-factory) from 8.0.0.
- **Every change, release by release**: the
  [CHANGELOG](https://github.com/CourtHive/competition-factory/blob/master/packages/competition-factory/CHANGELOG.md).

## A record says why it is in its state

The main idea of 7.x is that a competition record can say why it holds what it holds, and that a correction
leaves a draw where the corrected entry would have left it.

`matchUp.sideExitProvenance` records, per side, the exit that reached it, the status the side was given and the
`sourceMatchUpId` of the matchUp that produced it. `positionAssignment.byeFromPropagation` marks a BYE that an
exit cascade placed. When a result is corrected, the cascade uses these to take back exactly what it placed.
Read provenance, not `matchUpStatus`, to ask whether an exit reached a matchUp.

→ [Exit Propagation](./concepts/exit-propagation.md)

## Exit propagation and the outcome pipeline

A `WALKOVER`, `DEFAULTED` or double exit travels through a draw and its linked structures under stated
rules. Re-applying the same outcome does nothing. A refused call writes nothing. A produced exit stays pending,
with no `winningSide`, until a participant arrives. A BYE stays a BYE. Clearing or re-scoring a result
withdraws the exits it produced. The scoring policy decides the propagation flags, in both directions.

The outcome pipeline behind `setMatchUpStatus` is written down as a specification and pinned by a test corpus.
8.0 runs only the v2 implementation of that specification.

→ [Exit Propagation](./concepts/exit-propagation.md#guarantees),
[The outcome pipeline](./concepts/outcome-pipeline.md)

## Integrity checks

`getDrawInconsistencies` reports states a draw should never reach, including `BYE_ADVANCEMENT_MISSING`,
`PROPAGATED_EXIT_LOST` and `STALLED_POSITION`, which is an error: a position nobody can reach. A stalled draw
is not `valid`.

→ [getDrawInconsistencies](./governors/query-governor.md#getdrawinconsistencies)

## Presence: check-in and sign-in

Check-in and sign-in are typed `PresenceAttestation` collections: `matchUp.checkIns[]` for a match and
`participant.presence[]` for the tournament. An attestation records who attested, when it happened and when it
was recorded. A check-in names an individual, never a PAIR or TEAM. Who attested is never emitted in bulk;
read it with `getParticipantPresenceHistory` or `getMatchUpCheckInHistory`. As-of-date queries answer who was
signed in on a given day. A sanctioning policy can state whether presence is required, advisory or not used.

→ [checkInParticipant](./governors/matchup-governor.md#checkinparticipant),
[modifyParticipantsSignInStatus](./governors/participant-governor.md#modifyparticipantssigninstatus),
[migration §14–§18](./migration-7.0.0.md#14-4933-check-in-becomes-a-first-class-attestation)

## The LADDER draw type

A ladder is a continuous, challenge-driven competition. Participants hold an ordered standing and challenge
those above them. The `CHALLENGED` status is valid only in a `LADDER` draw. Movement waits for an attested
result. A decline, silence and a no-show are one kind of lapse. A ladder is ordered by `RANK` or `RATING`.

→ [Ladder](./concepts/draw-types/ladder.md)

## Dates, times and clocks

The four calendar intents are named: `tools.plainDate`, `tools.plainTime`, `tools.zonedDateTime` and an
absolute instant. Zoned conversion refuses an unknown zone rather than throwing or guessing. A competition
clock supplies "now" for the reads that depend on it, and a seeded random source makes generation
reproducible.

→ [Date and time handling](./concepts/date-time-handling.md#four-questions-not-one),
[Clocks and competition time](./concepts/competition-clock.md)

## Building and scheduling a tournament

Each write that builds a tournament is specified. A refused building write writes nothing, and a player may
play for only one team in an event. A person is never on both sides of a matchUp, nor in two matchUps of one
round.

The schedulers hold transit time between venues, skip the days an event does not play, keep a scheduled
matchUp on its day and check recovery and daily limits. A tournament date change carries through to event
dates and the scheduling profile. The simulation governor plays a draw out.

→ [Building a tournament](./concepts/building-a-tournament.md),
[The scheduling pipeline](./concepts/scheduling-pipeline.md),
[Simulation governor](./governors/simulation-governor.md)

## Standings, seasons and leaderboards

One standings engine orders round-robin groups, season tables and the competition leaderboard. It supports
head-to-head over the whole record, common-opponent ordering, divisions and conferences, bonus rules and league
presets. Seasons and series are defined in CODES, and their standings are derived from results across records.

→ [Standings](./concepts/standings.md), [Seasons](./concepts/season.md),
[Round robin tally policy](./policies/roundRobinTallyPolicy.md)

## Formats and scoring

`matchUpFormat` codes cover exactly-N and aggregate formats, scored, tallied, timed and rated over all N
segments, with a decider for a level total. The overtime grammar covers repeated overtime, golden and silver
goals and shootouts. A team collection can leave singles or doubles to the captains, resolved per encounter.

→ [matchUpFormat grammar](./codes/matchup-format-grammar.md), [Overtime](./codes/overtime/index.md),
[Format support](./scoring-engine/format-support.md),
[Captain's choice collections](./concepts/collectionMatchUpTypeChoice.mdx)

## Policies and public data

Applied policies are a first-class `appliedPolicies` attribute, and the CODES schema defines the stored
policies. Public participant documents hold what `getParticipants` emits under the privacy policy the caller
passes; without a participant template the call refuses rather than returning unfiltered data.

→ [attachPolicies](./governors/policy-governor.md#attachpolicies),
[readModel](./governors/query-governor.md#readmodel-toolkit)

## The published schema {#adoption-notes-7170}

The published CODES schema declares every field the engine stores, including `sideExitProvenance`,
`byeFromPropagation` and the presence attestations. Most definitions reject unlisted properties. If you validate
stored records against your own copy of the schema, update it to the published one.

→ [Data standards](./data-standards.md)

## Engines and tools

The async engines are typed. Queries that read no tournament state are also on `tools`, grouped by domain, so a
caller that holds the values needs no engine.

→ [Typed engine](./engines/typed-engine.md), [Tools overview](./tools/tools-overview.md)

## Performance {#performance-across-7x}

Repeated whole-draw work was replaced by targeted hydration and reuse within a call. The measurements cover
different workloads and cannot be added into one factory-wide speedup.

→ [Performance](./concepts/performance.md)
