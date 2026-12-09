import { MutationLock } from '@Types/mutationLockTypes';

/**
 * The one expiry rule every lock path shares (check, clean, add, get).
 * Only an ISO expiresAt at or before `now` expires a lock. A missing expiresAt means permanent: `null` is
 * the stored form, but the default deep copy on setState turns `null` into `undefined`, so both must read
 * as permanent or a reloaded permanent lock would be cleaned up or replaced as if it had expired.
 */
export function isMutationLockExpired(lock: Pick<MutationLock, 'expiresAt'>, now: string): boolean {
  return typeof lock.expiresAt === 'string' && lock.expiresAt <= now;
}
