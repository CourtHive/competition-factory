import { awardNumber, unreadableAward } from './awardValue';
import { getTargetElement } from './getTargetElement';
import { isObject } from '@Tools/objects';

// constants and types
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { ErrorType } from '@Constants/errorConditionConstants';
import type { FlightConfig } from '@Types/rankingTypes';
import type { UnreadableAward } from './awardValue';

type GetAwardPointsArgs = {
  participantWon?: boolean;
  flightNumber?: number;
  drawSize?: number;
  valueObj: any;
  flights?: FlightConfig;
  level?: number;
};
type AwardPointsResult = {
  awardPoints: number;
  awardDefined: boolean;
  requireWin: boolean | undefined;
  /** `INVALID_VALUES` when the definition holds an award written as text that names no number; `info` says where */
  error?: ErrorType;
  info?: UnreadableAward & { param: string };
};
export function getAwardPoints({
  participantWon,
  flightNumber,
  valueObj,
  drawSize,
  flights,
  level,
}: GetAwardPointsArgs): AwardPointsResult {
  // refused before anything is resolved: an award that cannot be read is not a position left without points
  const unreadable = unreadableAward(valueObj, 'valueObj');
  if (unreadable) {
    const info = { param: 'valueObj', ...unreadable };
    return { error: INVALID_VALUES, info, awardPoints: 0, awardDefined: false, requireWin: undefined };
  }

  const getFlightValue = (flightNumber: number | undefined, targetElement: unknown): unknown => {
    if (!flightNumber) return;
    if (Array.isArray(targetElement)) {
      const arrayMember = targetElement.find((m) => m.flight === flightNumber || m.f === flightNumber);
      return arrayMember?.value ?? arrayMember?.v; // no member for this flight: no flight value
    }
    // a null level names nothing: it has no flight values to read
    if (isObject(targetElement)) {
      const flights = targetElement.flights || targetElement.f;
      if (Array.isArray(flights)) return flights[flightNumber - 1];
    }
    return undefined;
  };

  // the value a definition sets, or undefined when it sets none: an explicit 0 is "no points" and is a value
  const getValue = (obj: unknown, flightNumber: number | undefined): { value?: number } => {
    // only an object definition holds a level or a value of its own: any other definition is the candidate itself
    const definition = isObject(obj) ? obj : undefined;
    const targetElement = getTargetElement(level, definition?.level);
    // most specific first: the level's flight, the level, the definition's own flight, the definition's value
    const candidates = [
      getFlightValue(flightNumber, targetElement),
      targetElement,
      getFlightValue(flightNumber, definition),
      definition?.value ?? definition?.v ?? obj,
    ];
    // the first candidate that names a number decides; a number written as text is read as that number
    const value = candidates.map(awardNumber).find((candidate) => candidate !== undefined);
    return { value };
  };

  let awardPoints = 0;
  let awardDefined = false;
  let requireWin: boolean | undefined;
  let s, t, d;

  const winAccessor = (participantWon && 'won') || (participantWon === false && 'lost') || undefined;

  // without a drawSize only a default definition (one naming no drawSize or drawSizes) applies
  const hasDrawSize = drawSize !== undefined;

  if (Array.isArray(valueObj)) {
    let sizeDefined =
      hasDrawSize && valueObj.find((obj) => obj.drawSize === drawSize || obj.drawSizes?.includes(drawSize));

    // threshold attribute allows a definition for e.g. drawSize: 16 to apply to all LARGER drawSizes
    let thresholdMatched =
      hasDrawSize && valueObj.find((obj) => obj.drawSize && obj.threshold && drawSize > obj.drawSize);
    // a default definition can be provided which has no drawSize or drawSizes
    let defaultDef = valueObj.find((obj) => !obj.drawSize && !obj.drawSizes?.length);

    if (winAccessor !== undefined) {
      sizeDefined = sizeDefined?.[winAccessor];
      thresholdMatched = thresholdMatched?.[winAccessor];
      defaultDef = defaultDef?.[winAccessor];
    }
    s = getValue(sizeDefined, flightNumber).value;
    t = getValue(thresholdMatched, flightNumber).value;
    d = getValue(defaultDef, flightNumber).value;
    // the most specific definition that sets a value decides, even when that value is 0
    awardPoints = s ?? t ?? d ?? 0;
    awardDefined = [s, t, d].some((value) => value !== undefined);

    requireWin =
      (s !== undefined && sizeDefined.requireWin) ||
      (t !== undefined && thresholdMatched.requireWin) ||
      defaultDef?.requireWin;
  } else if (typeof valueObj === 'object') {
    let sizeDefined = hasDrawSize ? valueObj?.drawSizes?.[drawSize] : undefined;
    let defaultDef = valueObj;
    if (winAccessor !== undefined) {
      sizeDefined = sizeDefined?.[winAccessor];
      defaultDef = defaultDef?.[winAccessor];
    }
    s = getValue(sizeDefined, flightNumber).value;
    d = getValue(defaultDef, flightNumber).value;
    awardPoints = s ?? d ?? 0;
    awardDefined = [s, d].some((value) => value !== undefined);

    requireWin = s === undefined ? defaultDef?.requireWin : sizeDefined.requireWin;
  } else if (winAccessor === undefined) {
    // when using participantWon non-objects are not valid
    const flatValue = awardNumber(valueObj);
    if (flatValue !== undefined) {
      awardPoints = flatValue;
      awardDefined = true;
    }
  }

  if (flightNumber && flights?.pct?.[flightNumber]) {
    awardPoints = Math.round(awardPoints * flights.pct[flightNumber]);
  }

  // awardDefined tells an explicit 0 ("no points") from no award at all
  return { awardPoints, awardDefined, requireWin };
}
