// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/**',
      '.expo/**',
      'node_modules/**',
      'supabase/functions/**',
      'coverage/**',
      'android/**',
      'ios/**',
    ],
  },
  {
    rules: {
      // Hard blockers: real runtime bugs & dev leftovers
      'react-hooks/rules-of-hooks': 'error',
      'react/display-name': 'error',
      'no-debugger': 'error',

      // Warnings for gradual cleanup
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/static-components': 'warn',

      // Tuned for React Native / Expo SDK 58
      'react/no-unescaped-entities': 'off',
      'import/namespace': 'off',
      'react-hooks/refs': 'off',
    },
  },
  {
    files: ['__tests__/**/*.{ts,tsx}', 'jest.setup.ts', 'jest.config.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-console': 'off',
    },
  },
  {
    files: ['scripts/**/*.{js,mjs,cjs}'],
    languageOptions: {
      globals: {
        Buffer: 'readonly',
        process: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
    },
  },
]);
