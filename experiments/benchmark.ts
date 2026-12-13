import { join } from "node:path";
import { runExperiment } from "./runner";

await runExperiment("benchmark", join(import.meta.dir, "Bench.java"), process.argv.slice(2));
