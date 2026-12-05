/**
 * Standalone consumer smoke for the published factory dist.
 *
 * Imports a representative slice of the public surface from the installed
 * tarball (NOT from the source tree). If any of these imports fail to type,
 * the dist `.d.ts` is referencing something that didn't make it into the
 * published artifact — caught here, before users hit it.
 */

import type { addFinishingRounds as cjsFinishingRounds } from 'competition-factory/finishing-rounds' with {
  'resolution-mode': 'require',
};
import { addFinishingRounds } from 'competition-factory/finishing-rounds';
import type {
  Episode,
  EpisodeGame,
  EpisodeNeeded,
  EpisodePoint,
  EpisodeSet,
  PointsToDecoration,
} from 'competition-factory';

import {
  tournamentEngine,
  syncEngine,
  mocksEngine,
  globalState,
  forge,
  factoryConstants,
  topicConstants,
  tools,
  // Exported as `version` (the source name `factoryVersion` is aliased at the
  // package boundary). Aliased to `factoryVersion` here to avoid shadowing.
  version as factoryVersion,
} from 'competition-factory';

import type {
  FactoryEngineTyped,
  FactoryEngineMethod,
  MethodSignatures,
  Tournament,
  Event,
  MatchUp,
  Participant,
  DrawDefinition,
  Venue,
  HydratedMatchUp,
  HydratedParticipant,
  MethodRemovedResult,
  MutationFootprint,
  QueryFootprint,
  RecordFootprint,
} from 'competition-factory';

// --- Cast to the typed engine surface ---

const engine = tournamentEngine as unknown as FactoryEngineTyped;

// A server can plan operator-query loads before it has installed any engine state.
const queryFootprint = tools.getQueryFootprint({
  methods: [{ method: 'matchUpActions', params: { drawId: 'D1', eventId: 'E1', matchUpId: 'M1' } }],
});
const eventScopes: string[] = queryFootprint.eventIds;
const queryPartial: Tournament = tools.reduceRecordToFootprint({
  tournamentRecord: { tournamentId: 'T' },
  footprint: queryFootprint,
});
void eventScopes;
void queryPartial;

// --- an overloaded tool's ReturnType names its result, not a removed option's refusal ---
// `ReturnType` resolves against the last overload of the published declaration, so this reads the order consumers get.

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type PlannedFootprint = ReturnType<typeof tools.getMutationFootprint>;
const plannedIsMutationFootprint: Equal<PlannedFootprint, MutationFootprint> = true;
const queriedIsQueryFootprint: Equal<ReturnType<typeof tools.getQueryFootprint>, QueryFootprint> = true;
const footprintsShareOneShape: Equal<MutationFootprint, RecordFootprint> = true;
const filteredIsNotUndefined: Equal<ReturnType<typeof tools.attributeFilter>, unknown> = true;
const plannedDrawIds = (footprint: PlannedFootprint): string[] => footprint.drawIds;
const refusal: MethodRemovedResult = tools.getMutationFootprint({ methods: [], outcomePipeline: 'v2' });
// @ts-expect-error a removed option's refusal carries no footprint
void refusal.shards;
void [plannedIsMutationFootprint, queriedIsQueryFootprint, footprintsShareOneShape, filteredIsNotUndefined];
void plannedDrawIds;

// --- Engine method via the typed surface (typed param + return) ---

const result = engine.getEvents({ tournamentRecord: { tournamentId: 't' } as Tournament });
const events: Event[] | undefined = result.events;
void events;

// --- engine.q.* returns typed values without casts ---

const eventList: Event[] = engine.q.events();
const oneEvent: Event | undefined = engine.q.event();
const tournament: Tournament | undefined = engine.q.tournament();
const matchUps: HydratedMatchUp[] = engine.q.matchUps();
void eventList;
void oneEvent;
void tournament;
void matchUps;

// --- engine.inspect() returns the typed snapshot ---

const snap = engine.inspect();
const version: string = snap.version;
const counts = snap.loaded.counts;
void version;
void counts.matchUps;

// --- engine.on returns Unsubscribe and is per-topic typed ---
// The handler's `payload` is inferred from the topic literal — no annotation
// needed. FactoryEngineTyped inlines the generic so contextual typing flows
// through the cast.

const off = engine.on('addMatchUps', (payload) => {
  const tid: string = payload.tournamentId;
  const items: MatchUp[] = payload.matchUps;
  void tid;
  void items;
});
off();

// --- engine.build.event is chainable + .toRequest typed ---

const request = engine.build.event({ eventName: 'Smoke' }).singles().draw(8).toRequest();
const eventId: string = request.eventId;
const drawIds: string[] = request.drawIds;
void eventId;
void drawIds;

// --- closed surface: unknown methods fail at compile time ---

// @ts-expect-error — `notAMethod` is not in FactoryEngineMethod
const _unknown = engine.notAMethod;
void _unknown;

// --- type-only smoke for the rest of the dist surface ---

const _typedMethod: keyof MethodSignatures = 'getEvents';
const _knownMethod: FactoryEngineMethod = 'getEvent';
const _participants: Participant[] | undefined = undefined;
const _drawDefinitions: DrawDefinition[] | undefined = undefined;
const _venues: Venue[] | undefined = undefined;
const _hydrated: HydratedParticipant[] | undefined = undefined;
void _typedMethod;
void _knownMethod;
void _participants;
void _drawDefinitions;
void _venues;
void _hydrated;

// --- legacy / non-typed engine exports still importable ---

void syncEngine;
void mocksEngine;
void globalState;
void forge;
void factoryConstants;
void topicConstants;
void factoryVersion;

// --- scoring types a visualization consumer imports ---
//
// These are declared deep in the tree and were reachable only through the `scoreGovernor` namespace,
// which cannot be used in a named type import. `scoringVisualizations` redeclared the Episode shape
// locally for exactly that reason and the copy drifted. Asserting them HERE — against the installed
// tarball, under `moduleResolution: bundler`, which is what that consumer uses — is the only check
// that reproduces how a consumer actually resolves them.
type SmokeNeeded = EpisodeNeeded;
type SmokeEpisode = Episode;
type SmokeGame = EpisodeGame;
type SmokeSet = EpisodeSet;
type SmokePoint = EpisodePoint;
type SmokePointsTo = PointsToDecoration;

// `needed` on an Episode must BE the EpisodeNeeded type, not a look-alike.
const neededIsEpisodeNeeded: SmokeNeeded = {} as SmokeEpisode['needed'];
// `pointsToMatch` is the field a hand-written copy of this shape kept missing.
const carriesPointsToMatch: SmokePointsTo['pointsToMatch'] = [0, 0];

export type { SmokeGame, SmokeSet, SmokePoint };
export { neededIsEpisodeNeeded, carriesPointsToMatch };

// The standalone package entry includes its input and return declarations.
addFinishingRounds({ matchUps: [], finishingPositionOffset: 2 });
export const requireStamp: typeof cjsFinishingRounds = addFinishingRounds;
