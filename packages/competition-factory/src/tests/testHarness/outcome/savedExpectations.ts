import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { canonicalHash } from '@Tests/testHarness/corpus/hash';
import { PACKAGE_ROOT } from '@Tests/testHarness/repoRoot';
import path from 'node:path';

/**
 * Saved expectations for a scenario family: what a call left behind, kept as digests in a file beside the tests, so a
 * test compares the engine against a saved result without playing a second, reference run of the same scenario.
 *
 * One entry per scenario label: a digest of the returns, of the stored record and of the notices as the test compares
 * them, plus whatever small facts the test wants to keep beside them (`facts`). Three digests, not one, so a failure
 * says which of the three moved.
 *
 * Saving (`OUTCOME_SAVE_EXPECTATIONS=1`) is the only time the reference is computed: the test passes `reference`, a
 * function that plays the reference run, and the file is rewritten from what it returns. Otherwise `reference` is
 * never called and the entry is read from the file. A label the file does not hold has no expectation: `expectation`
 * returns undefined and the test decides what that means (most families save only the scenarios on their shape).
 *
 * `close()` goes in `afterAll`: it writes the file when saving, and otherwise fails on an entry no scenario asked for,
 * so the file cannot keep expectations the tests stopped reading. It also puts the time zone back: the family runs in
 * UTC from the moment its expectations are opened.
 */
export type Observed = { results: unknown; record: string; notices: unknown };
export type Saved<Facts> = { results: string; record: string; notices: string; facts: Facts };

export const SAVING = process.env.OUTCOME_SAVE_EXPECTATIONS === '1';

const SAVED_DIR = path.join(PACKAGE_ROOT, 'src', 'tests', 'mutations', 'outcome', 'saved');

const RELEASE_KEYS = new Set(['version', 'createdVersion', 'defaultsHash']);
const isPair = (held: unknown): held is [string, unknown] =>
  Array.isArray(held) && held.length === 2 && typeof held[0] === 'string';

/**
 * A value without what a factory stamp takes from the release: its `version`, `createdVersion` and `defaultsHash` move
 * with a release or a change of defaults, not with a write, and a saved digest has to outlive both. The stamp is found
 * wherever it is held, as the `factory` attribute or the `factory` extension, in a plain value, in an object graph
 * (`[key, value]` entries) or in a value kept as a JSON string, with or without a label before it.
 */
export function unstamped(value: unknown, stamp = false): unknown {
  if (typeof value === 'string') {
    // JSON, or a label and then JSON (`<topic> {…}`)
    const at = value.search(/[[{]/);
    if (at < 0) return value;
    try {
      return value.slice(0, at) + JSON.stringify(unstamped(JSON.parse(value.slice(at)), stamp));
    } catch {
      return value;
    }
  }
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const entries = value.length > 0 && value.every(isPair);
    // an extension, as graph entries: its `value` is the stamp when its `name` is `factory`
    const extension = entries && value.some(([key, held]) => key === 'name' && held === 'factory');
    return value
      .filter((held) => !(stamp && entries && RELEASE_KEYS.has(held[0])))
      .map((held) =>
        entries
          ? [held[0], unstamped(held[1], held[0] === 'factory' || (extension && held[0] === 'value'))]
          : unstamped(held),
      );
  }
  const held = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(held)
      .filter(([key]) => !(stamp && RELEASE_KEYS.has(key)))
      .map(([key, inner]) => [
        key,
        unstamped(inner, key === 'factory' || (held.name === 'factory' && key === 'value')),
      ]),
  );
}

/** the three digests of one observed run, each taken without the release a factory stamp carries */
export function digests({ results, record, notices }: Observed) {
  return {
    results: short(canonicalHash(unstamped(results))),
    record: short(canonicalHash(unstamped(JSON.parse(record)))),
    notices: short(canonicalHash(unstamped(notices))),
  };
}

/** twelve hex digits of a `sha256:` digest: enough to tell two results apart, and a fraction of the file */
const short = (hash: string) => hash.slice('sha256:'.length, 'sha256:'.length + 12);

/** an entry as the file holds it: the three digests on one line, with the facts beside them when there are any */
type Entry<Facts> = string | [string, Facts];

function toEntry<Facts>({ results, record, notices, facts }: Saved<Facts>): Entry<Facts> {
  const line = `${results} ${record} ${notices}`;
  return facts && Object.keys(facts).length ? [line, facts] : line;
}

function fromEntry<Facts>(entry: Entry<Facts>): Saved<Facts> {
  const [line, facts] = typeof entry === 'string' ? [entry, {} as Facts] : entry;
  const [results, record, notices] = line.split(' ');
  return { results, record, notices, facts };
}

// A selective save replays only the named entries. All other cases still check their saved results.
export function savedExpectations<Facts = Record<string, never>>(name: string, only?: ReadonlySet<string>) {
  const file = path.join(SAVED_DIR, `${name}.json`);
  const entries: Record<string, Entry<Facts> | 0> =
    (!SAVING || only) && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  // `0` is a scenario the reference run gave no expectation for: it is saved too, so a scenario the file has never
  // seen is told apart from one it was saved without
  const stored: Record<string, Saved<Facts> | undefined> = Object.fromEntries(
    Object.entries(entries).map(([label, entry]) => [label, entry === 0 ? undefined : fromEntry(entry)]),
  );
  const written: Record<string, Saved<Facts> | undefined> = {};
  const asked = new Set<string>();
  // A generated tournament takes its dates from the local day, so the stored record differs by time zone. The
  // expectations are saved and read in UTC, whatever zone the run was started in; `close()` puts the zone back,
  // since a worker may go on to another file.
  const zone = process.env.TZ;
  process.env.TZ = 'UTC';

  return {
    /**
     * The saved expectation for `label`. When saving, `reference` is played and what it returns is kept: `undefined`
     * from it means the scenario has no expectation, and that is kept as well. A label the file does not hold at all
     * is an error: the scenarios changed, and the expectations have to be saved again.
     */
    expectation(
      label: string,
      reference: (previous?: Saved<Facts>) => { observed: Observed; facts: Facts } | undefined,
    ) {
      if (asked.has(label)) throw new Error(`saved expectations (${name}): label asked twice: ${label}`);
      asked.add(label);
      if (!SAVING || (only && !only.has(label))) {
        if (!(label in stored)) throw new Error(`saved expectations (${name}): nothing saved for: ${label}`);
        return stored[label];
      }
      const played = reference(stored[label]);
      written[label] = played && { ...digests(played.observed), facts: played.facts };
      return written[label];
    },
    /** which of the three parts of `observed` differ from the saved expectation; empty when it is met */
    differing(saved: Saved<Facts>, observed: Observed) {
      const own = digests(observed);
      return (['results', 'record', 'notices'] as const).filter((part) => own[part] !== saved[part]);
    },
    close() {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
      if (SAVING) {
        // Do not publish a partial refresh if a selected case failed or never ran.
        for (const label of only ?? []) {
          if (!Object.hasOwn(stored, label) || !Object.hasOwn(written, label))
            throw new Error(`saved expectations (${name}): incomplete refresh of ${label}`);
        }
        mkdirSync(SAVED_DIR, { recursive: true });
        // one entry a line, in label order, so a diff names the scenarios that moved
        const lines = Object.entries({ ...stored, ...written })
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([label, saved]) => `${JSON.stringify(label)}: ${saved ? JSON.stringify(toEntry(saved)) : 0}`);
        writeFileSync(file, `{\n${lines.join(',\n')}\n}\n`);
        return;
      }
      const unread = Object.keys(stored).filter((label) => !asked.has(label));
      if (unread.length)
        throw new Error(`saved expectations (${name}): ${unread.length} never asked, first: ${unread[0]}`);
    },
    size: () => Object.keys(SAVING && !only ? written : stored).length,
  };
}
