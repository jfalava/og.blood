import { defineStandard } from "@jfalava/ts-standard";

export default defineStandard({
  ci: {
    // Builds the Blood modules, and compares and times cards. `check` only has Bun.
    jobs: ["cards"],
    // `cards` runs .agents/setup and `check` validates Dependabot's configuration.
    ignoreRemove: [".agents/**", ".github/dependabot.yml"],
  },
});
