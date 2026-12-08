import { isGendered } from '@Validators/isGendered';
import { isMixed } from '@Validators/isMixed';
import { isOther } from '@Validators/isOther';
import { isAny } from '@Validators/isAny';

// A collection's gender: MALE, FEMALE, MIXED or ANY in either form (extended or short code), or OTHER (O),
// which line-up generation reads as unrestricted. An absent gender is open. Anything else is unrecognised.
export function isCollectionGender(gender: unknown): boolean {
  return gender == null || isGendered(gender) || isMixed(gender) || isAny(gender) || isOther(gender);
}
