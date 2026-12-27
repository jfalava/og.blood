import { defineConfig } from "oxfmt";

export default defineConfig({
  printWidth: 100,
  sortPackageJson: { sortScripts: true },
  ignorePatterns: [
    "node_modules/**",
    "out/**",
    // Paths the ci.yml `changes` filter skips: `check` must not read them, or a mistake in one
    // fails the next unrelated push.
    "README.md",
    ".github/dependabot.yml",
  ],
});
