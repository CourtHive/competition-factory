---
name: draws-and-positioning
description: Create events and draws with competition-factory (addEvent, addEventEntries, generateDrawDefinition, addDrawDefinition) and place, swap, remove or seed participants through positionActions, acting on each offered action by calling its method with its own payload. Use when building a draw of any type, positioning participants automatically or by hand, or building a UI that offers only the position changes the rules allow.
---

# Creating draws and placing participants

A draw is built in three steps: enter participants in an event, generate a draw definition, attach it to the event.
After that, every change to a draw position goes through the same loop: ask `positionActions` what is allowed at a
position, pick one of the `validActions`, and call `engine[action.method]` with `action.payload` plus the one value the
action asks for. The client never reimplements the rules.

## Build a draw

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

// a tournament with 12 participants and no events yet
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  participantsProfile: { participantsCount: 12 },
  setState: true,
});
const participantIds = (tournamentRecord.participants ?? []).map((participant) => participant.participantId);

const added = tournamentEngine.addEvent({ event: { eventName: 'Open Singles', eventType: 'SINGLES' } });
assert.ok(added.event, 'addEvent returns the event it added');
const eventId = added.event.eventId;
assert.ok(tournamentEngine.addEventEntries({ eventId, participantIds }).success);

// generateDrawDefinition returns the draw; addDrawDefinition stores it on the event
const generated = tournamentEngine.generateDrawDefinition({
  drawType: 'SINGLE_ELIMINATION',
  drawSize: 16, // 12 entries in 16 positions: four BYEs, placed beside the seeds
  seedsCount: 4,
  eventId,
});
assert.ok(generated.success && generated.drawDefinition);
assert.ok(tournamentEngine.addDrawDefinition({ eventId, drawDefinition: generated.drawDefinition }).success);

const { drawId } = generated.drawDefinition;
const structureId = generated.drawDefinition.structures?.[0]?.structureId ?? '';
const { positionAssignments = [] } = tournamentEngine.getPositionAssignments({ drawId, structureId });
assert.equal(positionAssignments.length, 16);
assert.equal(positionAssignments.filter((assignment) => assignment.bye).length, 4);
```

`generateDrawDefinition` positions participants automatically unless `automated: false`. Other draw types take the same
call: `ROUND_ROBIN`, `FEED_IN_CHAMPIONSHIP`, `COMPASS`, `CURTIS_CONSOLATION`, `DOUBLE_ELIMINATION`, `AD_HOC`, `LADDER` and
more; see [Draw Types](https://courthive.github.io/competition-factory/docs/concepts/draw-types). Seeding comes from
the participants' scale values (`seedingScaleName`) under the attached seeding policy.

## Act on what positionActions offers

`positionActions({ drawId, structureId, drawPosition })` returns `validActions`. Each action has a `type`, the engine
`method` that performs it and a `payload` already holding `drawId`, `structureId` and `drawPosition`. Add only what the
action asks for, then call the method:

| type                                       | method                             | add to the payload                                                                   |
| ------------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------ |
| `ASSIGN`                                   | `assignDrawPosition`               | `participantId`, one of `availableParticipantIds`                                    |
| `SWAP`                                     | `swapDrawPositionAssignments`      | the other position, appended to `payload.drawPositions`, from `availableAssignments` |
| `ALTERNATE`                                | `alternateDrawPositionAssignment`  | `alternateParticipantId`, one of `availableAlternatesParticipantIds`                 |
| `LUCKY`                                    | `luckyLoserDrawPositionAssignment` | `luckyLoserParticipantId`, one of `availableLuckyLoserParticipantIds`                |
| `QUALIFIER`                                | `qualifierDrawPositionAssignment`  | `qualifyingParticipantId`, one of `qualifyingParticipantIds`                         |
| `SEED_VALUE`                               | `modifySeedAssignment`             | `seedValue`                                                                          |
| `REMOVE`, `WITHDRAW`, `BYE`, `REMOVE_SEED` | as offered                         | nothing: the payload is complete                                                     |

An action that is not offered is not allowed in the draw's current state (an active position, a played result, the
attached [position actions policy](https://courthive.github.io/competition-factory/docs/policies/positionActions)).
Offer only what `positionActions` returns. A method called directly still validates its own parameters, and a refused
call writes nothing.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
const { drawDefinition } = tournamentEngine.getEvent({ drawId });
const structureId = drawDefinition?.structures?.[0]?.structureId ?? '';
const participantAt = (drawPosition: number) =>
  tournamentEngine
    .getPositionAssignments({ drawId, structureId })
    .positionAssignments?.find((assignment) => assignment.drawPosition === drawPosition)?.participantId;

const [first, fifth] = [participantAt(1), participantAt(5)];
const { validActions = [] } = tournamentEngine.positionActions({ drawId, structureId, drawPosition: 1 });
const swap = validActions.find((action) => action.type === 'SWAP');
assert.ok(swap && 'availableAssignments' in swap);

// the action's own payload, plus the position chosen from what it offers
const target = swap.availableAssignments?.find((assignment) => assignment.drawPosition === 5);
assert.ok(target);
const offered = (swap.payload?.drawPositions as number[] | undefined) ?? [];
const payload = { ...swap.payload, drawPositions: [...offered, target.drawPosition] };
const result = tournamentEngine.executionQueue([{ method: swap.method ?? '', params: payload }]);
assert.ok(result.success);

assert.equal(participantAt(1), fifth);
assert.equal(participantAt(5), first);
```

Running the offered method through `executionQueue([{ method, params }])` keeps the call typed when the method name is
a runtime string, and is the same shape a client sends to a server (see the
[execution-queue skill](../execution-queue/SKILL.md)). Calling `tournamentEngine.swapDrawPositionAssignments(payload)`
directly does the same thing.

## Placing by hand

Generate with `automated: false` to get an empty structure, then fill positions through `ASSIGN`:

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  eventIds: [eventId],
} = mocksEngine.generateTournamentRecord({
  eventProfiles: [{ eventName: 'Open', participantsProfile: { participantsCount: 4 } }],
  setState: true,
});
const generated = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 4, automated: false });
assert.ok(generated.success && generated.drawDefinition);
tournamentEngine.addDrawDefinition({ eventId, drawDefinition: generated.drawDefinition });
const { drawId } = generated.drawDefinition;
const structureId = generated.drawDefinition.structures?.[0]?.structureId ?? '';

for (const drawPosition of [1, 2, 3, 4]) {
  const { validActions = [] } = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
  const assign = validActions.find((action) => action.type === 'ASSIGN');
  const participantId = (assign?.availableParticipantIds as string[] | undefined)?.[0];
  assert.ok(assign && participantId);
  const placed = tournamentEngine.executionQueue([
    { method: assign.method ?? '', params: { ...assign.payload, participantId } },
  ]);
  assert.ok(placed.success);
}

const { positionAssignments = [] } = tournamentEngine.getPositionAssignments({ drawId, structureId });
assert.ok(positionAssignments.every((assignment) => assignment.participantId));
```

## When a change is refused

- `CONTRADICTORY_POSITION_ACTION`: the change contradicts a recorded result. `context.mustClear` lists the results and
  placements to clear, in order, before retrying.
- `ACTIVE_DRAW_POSITION`: the participant has played (or has a walkover or default recorded) at that seat.
- `PARTICIPANT_ENTRY_NOT_FOUND` / `PARTICIPANT_NOT_FOUND`: enter the participant in the event before placing it.

## Further reading

- [Position actions policy and every action](https://courthive.github.io/competition-factory/docs/policies/positionActions)
- [Draws overview](https://courthive.github.io/competition-factory/docs/concepts/draws-overview)
- [Draw positions](https://courthive.github.io/competition-factory/docs/concepts/draw-positions)
- [Generation governor](https://courthive.github.io/competition-factory/docs/governors/generation-governor)
- [Draws governor](https://courthive.github.io/competition-factory/docs/governors/draws-governor)
