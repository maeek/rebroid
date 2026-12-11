const eslint = require("@eslint/js");
const tsParser = require("@typescript-eslint/parser");
const tsPlugin = require("@typescript-eslint/eslint-plugin");
const prettier = require("eslint-config-prettier");

const viewerFiles = ["src/modules/display/viewer/src/**/*.ts"];

const rules = {
  ...tsPlugin.configs.recommended.rules,
  ...prettier.rules,
  "no-undef": "off",
  "no-empty": ["error", { allowEmptyCatch: false }],
  "no-nested-ternary": "error",
  "@typescript-eslint/no-unused-vars": [
    "error",
    { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
  ],
  // An intentionally empty callback, such as an ignored rejection, needs a
  // comment that says why.
  "@typescript-eslint/no-empty-function": "error",
  "no-restricted-syntax": [
    "error",
    {
      selector:
        "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression[body.type='Identifier'][body.name='undefined']",
      message:
        "Do not swallow rejections silently. Log them, or use an empty block with a comment that says why ignoring is correct.",
    },
  ],
  "@typescript-eslint/no-explicit-any": "error",
  "@typescript-eslint/no-floating-promises": [
    "error",
    {
      // Fire-and-forget work goes through a logging helper, not `void`.
      ignoreVoid: false,
      // node:test registers these synchronously; the runner owns their promises.
      allowForKnownSafeCalls: [
        {
          from: "package",
          package: "node:test",
          name: ["test", "it", "describe", "suite"],
        },
      ],
    },
  ],
  "@typescript-eslint/no-misused-promises": "error",
};

module.exports = [
  {
    ignores: ["dist/**", "coverage/**", "node_modules/**", "public/**"],
  },
  eslint.configs.recommended,
  {
    files: ["src/**/*.ts"],
    ignores: viewerFiles,
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: __dirname,
        sourceType: "module",
      },
    },
    plugins: { "@typescript-eslint": tsPlugin },
    rules,
  },
  {
    // The browser viewer bundle has its own DOM tsconfig.
    files: viewerFiles,
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        project: "./src/modules/display/viewer/tsconfig.json",
        tsconfigRootDir: __dirname,
        sourceType: "module",
      },
    },
    plugins: { "@typescript-eslint": tsPlugin },
    rules,
  },
  {
    // Tests attach no-op handlers to mark a rejection handled before asserting
    // it later, and use no-op fakes for collaborators they do not observe.
    files: ["src/**/*.spec.ts"],
    rules: {
      "@typescript-eslint/no-empty-function": "off",
      "no-restricted-syntax": "off",
    },
  },
];
