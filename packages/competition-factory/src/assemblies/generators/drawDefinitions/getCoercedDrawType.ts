import { decorateResult } from '@Functions/global/decorateResult';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { ensureInt } from '@Tools/ensureInt';
import { nextPowerOf2 } from '@Tools/math';

// constants and types
import { MULTI_STRUCTURE_DRAWS, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { INVALID_DRAW_SIZE } from '@Constants/errorConditionConstants';
import { DrawTypeUnion } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

/**
 * `drawTypeCoercion` turns a draw too small for its type into a SINGLE_ELIMINATION draw:
 * - `true`: drawSize 2 of any type that is not ad hoc, and a multi-structure draw type below drawSize 4
 * - a number N: any drawSize up to N
 *
 * A coerced drawSize is rounded up to a power of 2; the positions added are filled by BYEs.
 */
export function getCoercedDrawType(params): ResultType & { drawType: DrawTypeUnion; drawSize?: number } {
  const { drawTypeCoercion, enforceMinimumDrawSize } = params;
  const drawSize = ensureInt(params.drawSize);
  const requestedDrawType: DrawTypeUnion = params.drawType || SINGLE_ELIMINATION;

  const coercible = !!drawTypeCoercion && !!drawSize && !isAdHocType(params.drawType);
  const sizeLimit = typeof drawTypeCoercion === 'number' ? drawTypeCoercion : undefined;
  const multiStructure = MULTI_STRUCTURE_DRAWS.includes(requestedDrawType);
  const coerce =
    coercible &&
    requestedDrawType !== SINGLE_ELIMINATION &&
    (sizeLimit === undefined ? drawSize === 2 || (multiStructure && drawSize < 4) : drawSize <= sizeLimit);

  if (coerce) {
    const coercedDrawSize = nextPowerOf2(drawSize);
    return { drawType: SINGLE_ELIMINATION, drawSize: coercedDrawSize || drawSize };
  }

  if (drawSize && multiStructure && drawSize < 4 && enforceMinimumDrawSize) {
    return {
      ...decorateResult({
        context: {
          enforceMinimumDrawSize,
          drawType: requestedDrawType,
          drawSize,
        },
        result: { error: INVALID_DRAW_SIZE },
        stack: 'getCoercedDrawType',
      }),
      drawType: requestedDrawType,
    };
  }

  return { drawType: requestedDrawType };
}
