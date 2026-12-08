// Pinned to 'en'. An unqualified `localeCompare` resolves against the HOST's
// default locale, and locales genuinely disagree about where accented
// characters belong: Swedish, Finnish and Danish collation sort ö/ä/å AFTER z,
// while English sorts them with o/a. So the same data sorted on a server in
// Stockholm came out in a different order than in New York, with nothing in the
// code to point at.
//
// No behaviour change for the current callers, which sort ASCII identifiers and
// enum constants — participantId and matchUpId pair keys, collectionIds, gender
// constants — where every locale agrees. The pin closes a trap rather than
// fixing a live defect: a helper named `stringSort` invites use on human names,
// and tennis surnames carry diacritics constantly.
//
// That the ordering was undetermined is visible in this function's own tests,
// which fed it 'café'/'cafe'/'cafè' and 'ñ'/'n'/'o' and could only assert that
// the result had three elements. They assert the order now.
// Intl.Collator coerces values to strings before comparing them.
const collator: { compare(a: unknown, b: unknown): number } = new Intl.Collator('en');

// The collator treats canonically equivalent spellings (a composed é and e + combining accent) as
// equal. Callers build pair keys from sorted IDs, so distinct strings must never tie: a tie is broken by
// code units, which makes the order total and the key independent of input order.
export function stringSort(a: unknown, b: unknown) {
  const first = String(a || '');
  const second = String(b || '');
  const collated = collator.compare(first, second);
  if (collated) return collated;
  if (first === second) return 0;
  return first < second ? -1 : 1;
}
