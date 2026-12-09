module.exports = {
  root: true,
  env: {
    node: true,
    es2022: true,
  },
  parserOptions: {
    ecmaVersion: "latest",
    sourceType: "module",
    ecmaFeatures: { jsx: true },
  },
  globals: {
    __IRPA_STAGING_BUILD__: "readonly",
    __IRPA_DEFAULT_GATEWAY_URL__: "readonly",
  },
  rules: {
    "no-undef": "error",
    "no-use-before-define": ["error", { variables: true, functions: false }],
    "no-shadow": "error",
  },
  overrides: [
    {
      files: ["src/**/*.{js,mjs,cjs,jsx}"],
      env: { browser: true },
    },
    {
      files: ["tests/browser/**/*.{js,mjs,cjs,jsx}"],
      env: { browser: true },
      globals: {
        navigator: "readonly",
        caches: "readonly",
        sessionStorage: "readonly",
      },
    },
  ],
};
