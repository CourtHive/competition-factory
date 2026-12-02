/** Compiler assertions for the 8.0.0 scheduling, venue and publishing types that were `any`; imported by nothing. */
import type { VirtualCourt, VirtualCourtBooking } from '@Helpers/scheduling/generateVirtualCourts';
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { CourtGridRow } from '@Helpers/scheduling/courtGridRows';
import type { Availability, Booking, Court } from '@Types/tournamentTypes';
import type { VenueReport } from '@Query/venues/venuesReport';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ScheduleRow } from '@Types/viewTypes';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Method<M extends keyof FactoryEngineTyped> = FactoryEngineTyped[M] extends (...args: infer A) => infer R
  ? { params: NonNullable<A[0]>; result: R }
  : never;
type Param<M extends keyof FactoryEngineTyped, K extends keyof Method<M>['params']> = Method<M>['params'][K];
type Payload<M extends keyof FactoryEngineTyped, K extends string> = NonNullable<
  Extract<Method<M>['result'], { [P in K]?: unknown }>[K]
>;

// 8.0.0: venues, courts and the court grid
export type VenueAndCourtTypes = [
  Assert<Equal<Param<'addCourt', 'court'>, Partial<Court> | undefined>>,
  Assert<Equal<Param<'addCourts', 'courtTimings'>, Partial<Availability>[] | undefined>>,
  Assert<Equal<Param<'addVenue', 'context'>, Record<string, unknown> | undefined>>,
  Assert<Equal<Param<'enableCourts', 'courtIds'>, string[] | undefined>>,
  Assert<Equal<Param<'publicFindCourt', 'courtId'>, string | undefined>>,
  Assert<Equal<Payload<'addCourtGridBooking', 'booking'>, Booking>>,
  Assert<Equal<Payload<'removeCourtGridBooking', 'booking'>, Booking>>,
  Assert<Equal<Payload<'generateVirtualCourts', 'virtualCourts'>, VirtualCourt[]>>,
  Assert<Equal<Payload<'generateVirtualCourts', 'assignedBookings'>, VirtualCourtBooking[]>>,
  Assert<Equal<Payload<'getVenuesReport', 'venuesReport'>, VenueReport[]>>,
  Assert<Equal<NonNullable<Booking['courtOrder']>, number>>,
  // a grid built from hydrated matchUps is a ScheduleRow
  Assert<Equal<CourtGridRow<HydratedMatchUp>, ScheduleRow>>,
];
