import { defineStandard } from "@jfalava/ts-standard";

export default defineStandard({
  ci: {
    // Builds the Blood modules, and compares and times cards. `check` only has Bun.
    jobs: ["cards"],
    // The `cards` job runs .agents/setup, so a change to it has to run CI.
    ignoreRemove: [".agents/**"],
  },
});
