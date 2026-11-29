import js from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';

const restrictedSyntax = [
  'error',
  {
    selector:
      "CallExpression[callee.object.name='JSON'][callee.property.name='parse'] > CallExpression[callee.object.name='JSON'][callee.property.name='stringify']",
    message:
      'Use structuredClone() to deep-copy — JSON.parse(JSON.stringify(x)) drops undefined/functions/Date/Map/Set and throws on cycles. For tournamentRecords use tools.makeDeepCopy, which carries factory extension semantics.',
  },
  // The TeamLevel brand says a list holds no tieMatchUps. Only `teamLevelMatchUps` may mint it: a cast would
  // assert what nothing checked, and the functions requiring the brand would count rubbers again.
  {
    selector:
      "TSAsExpression TSTypeReference[typeName.name='TeamLevel'], TSTypeAssertion TSTypeReference[typeName.name='TeamLevel']",
    message:
      'Do not cast to TeamLevel. Read the list through teamLevelMatchUps (src/acquire/teamLevelMatchUps.ts), which filters out tieMatchUps.',
  },
];

const nonProduction = ['src/tests/**', 'src/**/*.test.ts', 'src/**/*.spec.ts', 'src/**/__tests__/**', 'src/server/**'];
const elapsedClockFiles = [
  'src/global/state/globalState.ts',
  'src/forge/{privateRuntime,previewRunner,finishPreview,dryRun}.ts',
  'src/assemblies/engines/{sync/executionQueue,async/asyncExecutionQueue,parts/executeMethod,parts/logMethodNotFound}.ts',
];

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'coverage/**', '**/scratch/**', 'server/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts', '**/*.js'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        ...globals.node,
        ...globals.browser,
        ...globals.es2021,
        // a compile-time constant (src/global/state/compileTimeConstants.d.ts)
        __NOTICE_PAYLOAD_DIAGNOSTICS__: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
      sonarjs: sonarjs,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-empty-function': 'warn',
      '@typescript-eslint/no-empty-interface': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      '@typescript-eslint/no-use-before-define': 'off',
      '@typescript-eslint/no-useless-escape': 'off',
      'array-callback-return': 'warn',
      'no-console': 'error',
      'no-debugger': 'error',
      'no-duplicate-imports': 0,
      'no-nested-ternary': 'warn',
      'no-unneeded-ternary': 'warn',
      'no-unused-expressions': 'off',
      'no-unused-vars': 'off',
      'no-unassigned-vars': 'warn',
      'no-useless-assignment': 'warn',
      // Ban `JSON.parse(JSON.stringify(x))` as a deep-copy idiom. It silently drops `undefined`,
      // functions, `Date`/`Map`/`Set` and throws on cycles — and it was the idiom in use where a
      // shared privacy-policy fixture needed copying, next to three call sites that copied nothing at
      // all and mutated it in place. Machine-enforced because prose could not hold it.
      // Genuinely testing JSON serialization (a `toJSON` round-trip) is a different thing: disable the
      // rule on that line with a reason.
      'no-restricted-syntax': restrictedSyntax,
      'sonarjs/cognitive-complexity': ['warn', 30],
      'sonarjs/no-all-duplicated-branches': 'warn',
      'sonarjs/no-collapsible-if': 'warn',
      'sonarjs/no-collection-size-mischeck': 'warn',
      'sonarjs/no-duplicate-string': 'warn',
      'sonarjs/no-duplicated-branches': 'warn',
      'sonarjs/no-empty-collection': 'warn',
      'sonarjs/no-extra-arguments': 'warn',
      'sonarjs/no-gratuitous-expressions': 'warn',
      'sonarjs/no-identical-expressions': 'warn',
      'sonarjs/no-identical-functions': 'warn',
      'sonarjs/no-ignored-return': 'off',
      'sonarjs/no-misleading-array-reverse': 'off',
      'sonarjs/no-nested-template-literals': 'warn',
      'sonarjs/no-redundant-boolean': 'warn',
      'sonarjs/no-redundant-jump': 'warn',
      'sonarjs/no-small-switch': 'warn',
      'sonarjs/no-unused-collection': 'warn',
      'sonarjs/prefer-object-literal': 'warn',
      'sonarjs/prefer-single-boolean-return': 'warn',
      'sonarjs/todo-tag': 'off',
      complexity: ['off', 25],
      eqeqeq: ['warn', 'smart'],
    },
  },
  {
    /**
     * TYPE-AWARE LINTING. Scoped to every `.ts` under `src` — the tree `pnpm lint` and
     * `verify:lint` cover — so nothing else pays for the TypeScript program.
     *
     * Until this block existed the factory had no type-aware linting at all, and the gap was silent:
     * `pnpm lint` sat at zero warnings while SonarQube reported ~1800 S6606
     * (prefer-nullish-coalescing). `eslint-plugin-sonarjs` does not ship that rule under any name —
     * it lives in the Sonar scanner — so nothing in the repo could see what Sonar was seeing.
     *
     * The project is `tsconfig.base.json` rather than `tsconfig.json` DELIBERATELY: the build config
     * excludes the `.test.ts` files, and a file outside the program is a parser error rather than a
     * lint result. Lint covers the tests, so lint needs the config that includes them.
     */
    files: ['src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.base.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      /**
       * `a || b` -> `a ?? b`, but ONLY where the two are provably the same expression.
       *
       * `ignorePrimitives` is the whole point of this configuration. With it off the rule reports
       * 1823 sites; 1747 of those have a left-hand side whose type admits `''`, `0` or `false`, so
       * the swap is a behaviour change rather than a cleanup — and the rule offers it as a
       * suggestion, which `--fix` will happily apply 1747 times. Triaged before switching it on: of
       * the 167 number-typed sites, 92 default to `0` (identical either way) and the 44 unique
       * non-zero defaults are matchUpFormat values (`setTo || 6`, `bestOf || 3`, `winBy || 2`,
       * `tiebreakTo || 7`) where `0` is not a legal value. No defect among them.
       *
       * So the rule is configured to report exactly the object/array/function cases, where `||` and
       * `??` cannot disagree. Those were fixed when this landed; `--max-warnings 0` keeps it at zero.
       */
      '@typescript-eslint/prefer-nullish-coalescing': [
        'warn',
        { ignorePrimitives: { string: true, number: true, boolean: true, bigint: true } },
      ],
    },
  },
  {
    /**
     * `@Query` may not import `@Mutate`: a mutation is never exposed through `@Query`. A query
     * that can reach a mutation module rests its read-only guarantee on convention; three of them wrote to the record
     * they read until #5491 and the purity fix that added this rule.
     *
     * `ignores` is a RATCHET, not an allow-list: the files that still import a read-only helper or a type from a
     * mutation module (22 measured 2026-10-17; 1 after the layering moves, 2026-11-06). Each leaves the list
     * when its helper moves to `@Query`/`@Acquire`; nothing is ever added to it. A new file under src/query that
     * needs a helper living in `@Mutate` moves the helper.
     */
    files: ['src/query/**/*.ts'],
    ignores: ['src/query/extensions/getMatchUpDailyLimits.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@Mutate/*'],
              message:
                'src/query must not import from @Mutate. Move a read-only helper or type to @Query or @Acquire; a function that writes is a mutation and belongs in src/mutate.',
            },
          ],
        },
      ],
    },
  },
  {
    // Relocated direction fixtures keep their original test-only duplicate-string exemption.
    files: ['**/*.test.ts', 'src/tests/testHarness/outcome/directionFixtures.ts'],
    rules: {
      'sonarjs/no-duplicate-string': 'off',
      '@typescript-eslint/no-empty-function': 'off',
    },
  },
  {
    /**
     * Where `console` is legitimate. Everything else routes through `pushGlobalLog`, which only
     * records when devContext is on, so a library with no runtime deps stops writing to a
     * consumer's console.
     *
     * - globalLog.ts      — `printGlobalLog` IS the printer
     * - globalState.ts    — the default log sink, and the fallback when a custom sink throws
     * - *Validator.ts     — output sits behind a published `debug` option, default false
     * - src/server/**     — not reachable from src/index.ts and not part of the published bundle
     * - examples/asyncEngine/asyncGlobalState.ts — the server-side state provider: its console
     *                       IS the server's log sink, as globalState.ts is the default one
     * - catalogueNameWarnings.ts — a deprecation warning, once per process per input: process.emitWarning under
     *                       Node, the console only where there is no process
     */
    files: [
      'src/functions/global/globalLog.ts',
      'src/global/state/globalState.ts',
      'src/tools/catalogueNameWarnings.ts',
      'src/examples/asyncEngine/asyncGlobalState.ts',
      'src/scoring/replay/mcpValidator.ts',
      'src/scoring/replay/pbpValidator.ts',
      'src/server/**',
      'src/tests/**',
      '**/*.test.ts',
    ],
    rules: {
      'no-console': 'off',
    },
  },
  {
    // The parser overloads distinguish numeric tiebreak positions from string modifiers.
    files: ['src/helpers/matchUpFormatCode/parse.ts'],
    rules: {
      'no-redeclare': 'off',
      '@typescript-eslint/no-redeclare': 'error',
    },
  },
  {
    files: ['src/query/footprint/getMutationFootprint.ts'],
    rules: {
      'no-redeclare': 'off',
      '@typescript-eslint/no-redeclare': 'error',
    },
  },
  {
    // Node ESM build/audit scripts (*.mjs) — the main block only matches .ts/.js,
    // so without this these get js.recommended's no-undef but no Node globals,
    // flagging console/process/URL. Give them Node globals; skip the TS/sonar rules.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: nonProduction,
    rules: {
      'no-restricted-syntax': [
        ...restrictedSyntax,
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Read the call clock through tools/clock.',
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: [...nonProduction, 'src/tools/prng.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use tools/prng.' }],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: [...nonProduction, 'src/tools/clock.ts', ...elapsedClockFiles],
    rules: {
      'no-restricted-syntax': [
        ...restrictedSyntax,
        {
          selector:
            "NewExpression[callee.name='Date'][arguments.length=0], MemberExpression[object.name='Date'][property.name='now']",
          message: 'Read the call clock through tools/clock.',
        },
      ],
    },
  },
];
