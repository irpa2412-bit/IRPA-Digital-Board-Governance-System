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
    "no-shadow": "warn",
  },
  overrides: [
    {
      files: ["src/**/*.{js,mjs,cjs,jsx}"],
      env: { browser: true },
      rules: { "no-use-before-define": "error" },
    },
    {
      files: ["drive-gateway/src/**/*.{js,mjs,cjs,jsx}", "functions/**/*.{js,mjs,cjs,jsx}"],
      rules: { "no-use-before-define": "error" },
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
    {
      files: ["tests/fixtures/**/*.{js,mjs,cjs,jsx}", "tests/*browser*.mjs", "tests/**/*.playwright.mjs"],
      env: { browser: true },
    },
    {
      files: [
        "scripts/contrast-audit/axe-audit.mjs",
        "scripts/dashboard-hero-layout-check.mjs",
        "scripts/production-viewport-audit.mjs",
      ],
      env: { browser: true },
    },
  ],
};
