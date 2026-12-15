const path = require('path')
const { defaultConditionNames } = require('eslint-import-resolver-typescript')

// Folders whose copy goes through next-intl. Hard-coded JSX text and text in accessible-name or placeholder
// attributes fail lint there. Add a folder, such as 'src/features/help', once its strings are translated.
const translatedFolders = [
  'src/features/shell',
  'src/features/auth',
  'src/components',
  'src/shared/ui',
  'src/app',
  'src/features/help',
  'src/features/shortcuts',
  'src/hooks',
  'src/features/platform/components',
  'src/features/platform/details',
  'src/features/platform/features',
  'src/features/platform/hooks',
  'src/features/platform/metrics',
  'src/features/platform/services',
  'src/features/platform/system',
  'src/features/automations/automations-page',
  'src/features/applications/!(viewer)',
  'src/features/settings/activity',
  'src/features/settings/users',
  'src/features/settings/security',
  'src/features/automations/pages',
  'src/features/automations/step-trial',
  'src/features/settings/orchestrator',
  'src/features/settings/casting',
  'src/features/settings/backups',
  'src/features/settings/general',
  'src/features/settings/scheduled-tasks',
  'src/features/platform/pages',
  'src/features/applications/viewer'
]

const hardCodedCopyRules = {
  files: translatedFolders.flatMap(folder => [`${folder}/**/*.tsx`]),
  excludedFiles: ['*.spec.tsx', 'src/app/skeleton-contract-test/**'],
  rules: {
    'react/jsx-no-literals': ['error', { noStrings: false, ignoreProps: true }],
    'no-restricted-syntax': [
      'error',
      {
        selector:
          'JSXAttribute[name.name=/^(aria-label|aria-description|title|placeholder|alt|label|description)$/] > Literal[value=/[A-Za-z]/]',
        message: 'Translate this text with next-intl instead of writing it inline.'
      }
    ]
  }
}

/** @type {import('@types/eslint').Linter.Config} */
module.exports = {
  parser: '@typescript-eslint/parser',
  extends: [
    'eslint:recommended',
    'prettier',
    'plugin:import/recommended',
    'plugin:jsx-a11y/recommended',
    'plugin:react/recommended',
    'plugin:react-hooks/recommended',
    'plugin:@typescript-eslint/eslint-recommended',
    'plugin:testing-library/react'
  ],
  plugins: ['react', 'prettier', '@typescript-eslint', 'jsx-a11y', 'import', 'react-hooks', 'testing-library'],
  overrides: [
    ...(translatedFolders.length > 0 ? [hardCodedCopyRules] : []),
    {
      files: ['*.ts', '*.tsx'],
      excludedFiles: ['*.spec.ts', '*.spec.tsx'],
      extends: [
        'plugin:@typescript-eslint/eslint-recommended',
        'plugin:@typescript-eslint/recommended-requiring-type-checking'
      ],
      parserOptions: {
        project: path.resolve(__dirname, './tsconfig.json'),
        tsconfigRootDir: __dirname
      },
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/unbound-method': 'off',
        '@typescript-eslint/no-namespace': 'off',
        'react/react-in-jsx-scope': 'off'
      }
    },
    {
      files: ['*.d.ts'],
      rules: {
        'import/extensions': 'off'
      }
    },
    {
      // Plain Node runs these (the restore CLI and fixture generators), so relative imports name the `.ts` file.
      files: [
        'src/server/persistence/schema.ts',
        'src/server/persistence/migrations/**/*.ts',
        'src/server/persistence/restore/**/*.ts',
        'test/fixtures/**/*.ts'
      ],
      excludedFiles: ['*.spec.ts'],
      rules: {
        'import/extensions': ['error', 'always', { ignorePackages: true }]
      }
    },
    {
      files: ['e2e/**/*.ts'],
      rules: {
        'testing-library/prefer-screen-queries': 'off'
      }
    },
    {
      files: ['src/setup-tests.tsx'],
      rules: {
        'testing-library/no-manual-cleanup': 'off'
      }
    },
    {
      // Specs skip the type-aware override above, so repeat the rules TypeScript handles there.
      files: ['*.spec.ts', '*.spec.tsx'],
      rules: {
        'no-unused-vars': 'off',
        'react/react-in-jsx-scope': 'off'
      }
    },
    {
      files: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
      plugins: ['jest', 'testing-library'],
      extends: ['plugin:jest/recommended', 'plugin:testing-library/react'],
      rules: {
        'testing-library/render-result-naming-convention': 'off'
      }
    }
  ],
  env: {
    browser: true,
    node: true
  },
  parserOptions: {
    ecmaVersion: 2020,
    ecmaFeatures: {
      legacyDecorators: true,
      jsx: true
    }
  },
  settings: {
    'import/resolver': {
      node: {
        extensions: ['.js', '.jsx', '.ts', '.tsx']
      },
      typescript: {
        alwaysTryTypes: true,
        conditionNames: ['@rebroid/source', ...defaultConditionNames],
        project: './tsconfig.json'
      }
    },
    react: {
      version: 'detect'
    }
  },
  globals: {
    __DEV__: 'readonly',
    __DEMO__: 'readonly',
    __PROD__: 'readonly'
  },
  rules: {
    'max-len': ['error', { code: 120, ignoreComments: true, ignoreUrls: true, ignoreStrings: true }],
    'linebreak-style': 'off',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    'arrow-parens': 'off',
    'no-console': ['error', { allow: ['warn', 'error'] }],
    'no-nested-ternary': 'error',
    'no-shadow': 'off',
    '@typescript-eslint/no-shadow': ['error'],
    '@typescript-eslint/explicit-module-boundary-types': 'off',
    '@typescript-eslint/comma-dangle': 'off',
    'react/prop-types': 'off',
    'react/display-name': 'off',
    'react/function-component-definition': 'off',
    'react-hooks/error-boundaries': 'error',
    'react-hooks/immutability': 'error',
    'react-hooks/preserve-manual-memoization': 'error',
    'react-hooks/purity': 'error',
    'react-hooks/set-state-in-effect': 'error',
    'jsx-quotes': ['warn', 'prefer-single'],
    'prettier/prettier': 'error',
    'import/no-extraneous-dependencies': ['error', { devDependencies: true }],
    'import/named': 'off',
    'import/no-unresolved': 'error',
    'import/extensions': [
      'error',
      'ignorePackages',
      {
        jsx: 'never',
        ts: 'never',
        tsx: 'never',
        js: 'never'
      }
    ],
    'import/order': [
      'error',
      {
        alphabetize: { order: 'asc', caseInsensitive: true },
        pathGroupsExcludedImportTypes: ['react'],
        warnOnUnassignedImports: true,
        'newlines-between': 'never',
        groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'object', 'type'],
        pathGroups: [
          { pattern: 'react', group: 'builtin', position: 'before' },
          { pattern: '**/*.scss', group: 'type', position: 'after' },
          { pattern: './*.scss', group: 'type', position: 'after' },
          { pattern: '**/*.css', group: 'type', position: 'after' }
        ]
      }
    ],
    'eol-last': 'error'
  }
}
