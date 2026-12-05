import type { generateDynamicRatings } from '@Mutate/participants/scaleItems/generateDynamicRatings';
import type { ScaleItem } from '@Types/factoryTypes';
import type {
  DrawMaticRatings,
  DrawMaticRoundResult,
} from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/generateDrawMaticRound';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// 8.0.0: the ratings results are declared as they are held
export type RatingsResults = [
  // a dynamic rating run returns each participant's new scale item, not a bare number
  Assert<
    Equal<ReturnType<typeof generateDynamicRatings>['modifiedScaleValues'], Record<string, ScaleItem> | undefined>
  >,
  // drawMatic pairs by a number (ad hoc, competition form) or a dynamic run's scale item
  Assert<Equal<DrawMaticRatings, Record<string, number | ScaleItem>>>,
  Assert<Equal<DrawMaticRoundResult['modifiedScaleValues'], DrawMaticRatings | undefined>>,
];
