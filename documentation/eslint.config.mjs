import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import js from '@eslint/js';

// The docs site has its own install root (see pnpm-workspace.yaml), so it carries its own lint
// config rather than inheriting packages/competition-factory's.
//
// Type-aware on purpose: no-floating-promises / no-misused-promises need type information to know
// an expression is a Promise, and the demos load courthive-components with dynamic import().
// tsconfig.eslint.json supplies that type information for .js/.jsx; Docusaurus never reads it.
//
// eslint-plugin-react is absent because it does not support ESLint 10 yet. typescript-eslint's
// scope analysis already counts JSX references, so components used only in JSX are not "unused".
export default tseslint.config(
  {
    ignores: ['node_modules/**', 'build/**', '.docusaurus/**', 'static/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx}'],
    extends: [tseslint.configs.recommended],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.eslint.json',
        tsconfigRootDir: import.meta.dirname,
        ecmaFeatures: { jsx: true },
      },
      globals: { ...globals.browser, ...globals.node },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    // CommonJS build scripts (docusaurus.config.js, sidebars.js, *.cjs).
    files: ['*.cjs', 'docusaurus.config.js', 'sidebars.js', 'babel.config.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['docs/**/*.{js,jsx,ts,tsx}', 'src/**/*.{js,jsx,ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
);
