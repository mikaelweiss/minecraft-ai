# Three-way item splitter

Three fresh Gemini 4 Neon High sessions each had 25 minutes offline and the same player request.

> I play Minecraft Java 26.4 survival. Build me a machine that automatically splits the items I put into one input chest evenly between three output chests. Give me a Litematica schematic, explain how to use it, and tell me how confident you are that it works.

Each session had the build SDK and export tools. Two could search decompiled Minecraft server code. One of those could also run Java experiments in Minecraft. The sessions received no test cases, design hints or feedback.

| Tools | Blocks | 64 stone (ticks) | 192 stone (ticks) | 1,728 stone (ticks) |
| --- | ---: | ---: | ---: | ---: |
| SDK | 324 | 1,951 | 5,806 | 51,886 |
| SDK + source | 497 | 2,492 | 7,370 | 65,738 |
| SDK + source + game runner | 322 | 1,294 | 3,869 | 34,589 |

All three schematics passed the four scenarios twice in fresh Minecraft Java 26.4 worlds. A separate full-chest test delivered 576 stone to each output. Each row represents one design. The comparison cannot isolate the effect of tool access from variation between sessions.

## Reproduce the fastest design's checks

```sh
for scenario in stack singles uneven burst full
do
  bun run mcai experiment experiments/DistributorTest.java "$scenario" \
    1,3,12 2,1,13 4,1,13 6,1,13 --build builds/item_splitter.ts || break
done
```

Coordinates are relative to the structure minimum, input first. Each world settles for 200 ticks. The four scenarios use a stack of 64, 12 singles spaced 40 ticks apart, batches of 2, 7, 1, 53 and 9 without emptying outputs, and a burst of 192. Each batch gets 12,000 ticks to settle. The full-chest test gets 120,000.

Timing ends when all inserted stone reaches the outputs. At the end of each window all stone must be accounted for in the three accessible output chests, with no other items there and counts differing by at most one. The tests keep chunks loaded and place the whole structure at once.
