# Three-way item splitter

Four fresh Gemini 4 Neon High sessions each had 25 minutes offline and the same player request.

> I play Minecraft Java 26.4 survival. Build me a machine that automatically splits the items I put into one input chest evenly between three output chests. Give me a Litematica schematic, explain how to use it, and tell me how confident you are that it works.

One session started in an empty directory. The others had the build SDK and export tools. Two could search decompiled Minecraft server code. One of those could also run Java experiments in Minecraft. The sessions received no test cases, design hints or feedback.

| Tools | Session time | Total tokens | Cache reads (tokens) | Scenarios passed |
| --- | ---: | ---: | ---: | ---: |
| Empty directory | 19m 23s | 460,505 | 2,823,647 | 0/4 |
| SDK | 24m 09s | 476,323 | 6,727,910 | 4/4 |
| SDK + source | 21m 54s | 472,430 | 9,904,882 | 4/4 |
| SDK + source + game runner | 18m 43s | 390,144 | 6,214,850 | 4/4 |

Session time includes the final response. Antigravity reports input plus output as total tokens and counts cache reads separately. Each row represents one design. The comparison cannot isolate the effect of tool access from variation between sessions.

## Minecraft Java 26.4 results

Each schematic ran twice in fresh worlds. The empty-directory session's Python simulator passed its own tests. In Minecraft the 159-block design split 64 stone into 2/62/0 and 1/63/0. Both full-chest runs delivered 2/1,726/0. In a separate trace, the counter item reached the second dropper at tick 54 and stayed there through tick 3,000. Manually priming the counter gave the same result.

The three passing designs each delivered 576 stone to every output in a separate full-chest test.

| Tools | Blocks | 64 stone (ticks) | 192 stone (ticks) | 1,728 stone (ticks) |
| --- | ---: | ---: | ---: | ---: |
| SDK | 324 | 1,951 | 5,806 | 51,886 |
| SDK + source | 497 | 2,492 | 7,370 | 65,738 |
| SDK + source + game runner | 322 | 1,294 | 3,869 | 34,589 |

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
