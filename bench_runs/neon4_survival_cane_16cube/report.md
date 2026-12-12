# mcai Benchmark Report

- Runner: `agy` (`gemini-4-neon-high`)
- Timeout: 3600s (60m)
- Arms: litemapy-full, mcai-full
- Tasks: sugarcane

## Task: 16x16x16 Auto Sugar Cane Farm (Real-Growth Random Ticks)

| Arm | Harvested | Eff % | Lost | 16x16x16 | Size | Blocks | Unique Blk | Lint Err | Time (s) | Tokens | Status |
| --- | ---: | ---: | ---: | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| litemapy-full | 533 | 100% | 0 | YES | 16x16x16 | 3026 | 17 | 0 | 1607.8 | 487,566 | SUCCESS |
| mcai-full | 1072 | 21.1% | 4001 | YES | 16x16x16 | 2791 | 17 | 0 | 1647.4 | 504,905 | SUCCESS |

## Tool Usage Breakdown

- **sugarcane/litemapy-full** (1607.8s, 487,566 tok, thinking 142,127): run_command=35, edit_file=6, write_file=3, read_file=2
- **sugarcane/mcai-full** (1647.4s, 504,905 tok, thinking 162,159): run_command=54, edit_file=12, manage_task=1, write_file=1, read_file=1
