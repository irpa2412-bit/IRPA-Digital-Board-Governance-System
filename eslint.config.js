import globals from "globals";

const issuanceSources = [
  "src/documents/**/*.{js,jsx,mjs}",
  "src/pages/DocumentLifecycleModule.jsx",
  "src/pages/ProcurementPortal.jsx",
  "src/pages/FinancePortfolio.jsx",
  "src/FieldEntryDataGate.jsx",
  "src/components/DocumentRetrievalAccessPoint.jsx"
];

export default [
  {
    files: issuanceSources,
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } }
    },
    rules: {
      "no-undef": "error",
      "no-use-before-define": ["error", {
        functions: false,
        classes: false,
        variables: true,
        allowNamedExports: true
      }]
    }
  },
  {
    files: ["src/App.jsx", "src/main.jsx"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } }
    },
    rules: { "no-undef": "error" }
  }
];
