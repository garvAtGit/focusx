import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local tooling and third-party agent templates are not application code.
    ".agents/**",
    ".cursor/**",
    "local-scripts/**",
    "scratch/**",
    "preserved_before_testing/**",
  ]),
  {
    files: ["*.js", "scripts/**/*.js"],
    rules: {
      // Operational Node scripts in this repository intentionally use CommonJS.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    // Design-system guardrails (warnings, so they never block a build):
    // text under 12px is hard to read, and raw hex colours bypass the tokens
    // in globals.css (use bg-primary, text-muted-foreground, etc.).
    files: ["src/app/**/*.tsx", "src/components/**/*.tsx"],
    ignores: ["src/app/admin/**", "src/components/admin/**", "src/components/winter-arc/**"],
    rules: {
      "no-restricted-syntax": [
        "warn",
        {
          selector: "Literal[value=/\\btext-\\[(7|8|9|10|11)px\\]/]",
          message: "Text under 12px is hard to read. Use text-xs (12px) or larger.",
        },
        {
          selector: "Literal[value=/\\b(bg|text|border)-\\[#[0-9a-fA-F]{3,8}\\]/]",
          message: "Use a colour token (bg-primary, text-foreground, border-border...) instead of a raw hex value.",
        },
      ],
    },
  },
]);

export default eslintConfig;
