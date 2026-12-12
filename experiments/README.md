# Minecraft 26.4 simulation benchmark

One JVM can run repeated trials directly against Minecraft's server objects. On an Apple M4, 72,000 ticks with 12 bees took a median 0.82 seconds. Starting a fresh server took 2.94 to 6.07 seconds. Keep the server running across experiments.

## Reproduce

Use Bun and JDK 25 with `java` and `javac` on PATH. From the repository root run

```sh
bun install
bun run experiments/benchmark.ts
```

The runner uses the Mojang server bundle from `MINECRAFT_SERVER_JAR`, the benchmark cache, mcai, or Fabric Loom. Otherwise it downloads the bundle from Mojang. Each invocation creates a fresh world and CSV under `out/benchmark/run-*`. Optional arguments set the number of measured rounds and ticks per trial, for example `bun run experiments/benchmark.ts 2 24000`.

## Measurements

Apple M4, 24 GB, macOS arm64, Zulu OpenJDK 25.0.5.1, 2 GiB maximum heap. [Raw trials](results.csv) cover three sequential JVM launches. Each ran a 12,000-tick warmup per workload (round 0), then five measured rounds in rotating order. Each row below summarizes 15 measured trials. One hour means 72,000 ticks at 20 TPS.

| Workload | Median ticks/s | Median time per hour | Range | Median setup | Median reset |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty test area | 963,196 | 75 ms | 55 to 194 ms | 0.001 ms | 0.108 ms |
| 16 observer clocks | 134,746 | 534 ms | 425 to 770 ms | 0.105 ms | 0.323 ms |
| 16 hopper pairs | 385,032 | 187 ms | 160 to 409 ms | 0.174 ms | 0.275 ms |
| 12 bees, 4 hives, 12 flowers | 87,713 | 821 ms | 599 to 1,650 ms | 1.493 ms | 1.383 ms |

| JVM | Server startup | Peak JVM RSS | Entire command |
| --- | ---: | ---: | ---: |
| 1 | 2.94 s | 770.8 MiB | 13.87 s |
| 2 | 5.82 s | 741.5 MiB | 25.17 s |
| 3 | 6.07 s | 752.1 MiB | 23.07 s |

Server startup runs from Java main through chunk readiness. The entire command includes jar extraction, compilation, warmup, checks, all trials and shutdown. Tick timings include observations and exclude setup, reset and validation.

## Scope

The harness uses an unmodified server jar. It boots GameTest's flat world and calls the base server tick directly, bypassing real-time pacing and GameTest suite termination. The 16×16×16 test area occupies one forced chunk. Minecraft reported 729 loaded Overworld chunks. Time of day and weather stay fixed, natural mob spawning is off, and no players connect.

The CSV's `events` column counts power transitions on one observer, inventory occupancy changes on one hopper, or full hives emptied across all four hives. The harness checks hives every 20 ticks and resets full ones directly. The bees filled 55 to 56 hives per trial. This measures simulation cost and excludes harvesting machinery and item collection.

## Isolation

Clearing blocks left a live bee and pending block and fluid ticks. The harness also discards entities in its private Overworld and clears scheduled ticks and block events in the test area. It checks for remaining blocks, block entities, entities and queued ticks after each reset. Six probes checked again after 32 ticks. All 300 alternating 64-tick observer and hopper replays matched their reference traces across all 16 pairs.

No world file paths or modification times changed at measured round boundaries. Minecraft still uses storage at startup and shutdown. The harness shares world time, random state and chunk infrastructure between trials. These checks support reuse for the measured fixtures. They do not establish deterministic replay or isolation for arbitrary contraptions.
