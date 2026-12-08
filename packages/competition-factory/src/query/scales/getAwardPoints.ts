import { getTargetElement } from './getTargetElement';
import { isConvertableInteger } from '@Tools/math';
import { isObject } from '@Tools/objects';
import type { FlightConfig } from '@Types/rankingTypes';

type GetAwardPointsArgs = {
  participantWon?: boolean;
  flightNumber?: number;
  drawSize?: number;
  valueObj: any;
  flights?: FlightConfig;
  level?: number;
};
export function getAwardPoints({
  participantWon,
  flightNumber,
  valueObj,
  drawSize,
  flights,
  level,
}: GetAwardPointsArgs) {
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
    const candidates = [
      getFlightValue(flightNumber, targetElement),
      targetElement,
      definition?.value ?? definition?.v ?? obj,
    ];
    const value = candidates.find(
      // a whole number written as a string is accepted and returned as written, as it always was
      (candidate): candidate is number =>
        (typeof candidate === 'number' && Number.isFinite(candidate)) || isConvertableInteger(candidate),
    );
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
  } else if (isConvertableInteger(valueObj) && winAccessor === undefined) {
    // when using participantWon non-objects are not valid
    awardPoints = valueObj;
    awardDefined = true;
  }

  if (flightNumber && flights?.pct?.[flightNumber]) {
    awardPoints = Math.round(awardPoints * flights.pct[flightNumber]);
  }

  // awardDefined tells an explicit 0 ("no points") from no award at all
  return { awardPoints, awardDefined, requireWin };
}
