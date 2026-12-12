# mcai Benchmark Report

- Runner: `agy` (`gemini-4-neon-high`)
- Timeout: 900s (15m)
- Arms: no-tools, litemapy, mcschematic, rcon-mcp, mcai-static, mcai-full
- Tasks: sugarcane, castle

## Task 1: 16x16x16 Auto Sugar Cane Farm (Real-Growth Random Ticks)

| Arm | Harvested | Eff % | 16x16x16 | Size | Blocks | Lint Err | Time (s) | Turns | Tokens | Status |
| --- | ---: | ---: | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| no-tools | 0 | 0% | NO | 0x0x0 | 0 | 0 | 817.9 | 1 | 226,722 | TIMEOUT (No build artifact found at cutoff) |
| litemapy | 0 | 0% | NO | 0x0x0 | 0 | 0 | 845.7 | 1 | 249,233 | TIMEOUT (No build artifact found at cutoff) |
| mcschematic | 0 | 0% | NO | 0x0x0 | 0 | 0 | 803.7 | 1 | 224,215 | TIMEOUT (No build artifact found at cutoff) |
| rcon-mcp | 0 | 0% | YES | 16x16x16 | 3329 | 0 | 892.3 | 1 | 269,757 | TIMEOUT |
| mcai-static | 0 | 0% | YES | 16x16x16 | 3672 | 0 | 823.1 | 1 | 268,028 | SUCCESS |
| mcai-full | 6652 | 81.9% | YES | 16x16x16 | 3064 | 0 | 900 | 1 | 282,344 | TIMEOUT |

## Task 2: Intricate Multi-Room Castle

| Arm | Blocks | Unique Blk | Size | Lint Err | Time (s) | Turns | Tokens | Status |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| no-tools | 36019 | 102 | 65x38x65 | 4 | 748.8 | 1 | 266,329 | SUCCESS |
| litemapy | 65978 | 107 | 74x48x79 | 8 | 736.7 | 1 | 263,656 | SUCCESS |
| mcschematic | 38578 | 115 | 69x43x69 | 38 | 636.5 | 1 | 233,980 | SUCCESS |
| rcon-mcp | 0 | 0 | 0x0x0 | 0 | 851.8 | 1 | 294,082 | TIMEOUT (undefined is not an object (evaluating 'v.x')) |
| mcai-static | 66495 | 108 | 77x47x80 | 0 | 558.7 | 1 | 314,170 | SUCCESS |
| mcai-full | 43107 | 107 | 62x39x62 | 0 | 687.7 | 1 | 235,541 | SUCCESS |

## Tool Usage Breakdown

- **sugarcane/no-tools** (817.9s, 226,722 tok, thinking 107,107): run_command=5, search_web=2
- **sugarcane/litemapy** (845.7s, 249,233 tok, thinking 110,492): run_command=5
- **sugarcane/mcschematic** (803.7s, 224,215 tok, thinking 97,216): run_command=9
- **sugarcane/rcon-mcp** (892.3s, 269,757 tok, thinking 95,273): call_mcp_tool=23, run_command=6, read_file=4, edit_file=3, write_file=1
- **sugarcane/mcai-static** (823.1s, 268,028 tok, thinking 97,425): run_command=18, read_file=6, write_file=2, edit_file=1
- **sugarcane/mcai-full** (900s, 282,344 tok, thinking 79,184): run_command=29, edit_file=5, write_file=2, schedule=2, read_file=1
- **castle/no-tools** (748.8s, 266,329 tok, thinking 33,538): run_command=13, edit_file=6, search_web=2, write_file=1
- **castle/litemapy** (736.7s, 263,656 tok, thinking 37,705): run_command=11, edit_file=8, write_file=5
- **castle/mcschematic** (636.5s, 233,980 tok, thinking 31,839): run_command=12, edit_file=4, write_file=2
- **castle/rcon-mcp** (851.8s, 294,082 tok, thinking 26,015): run_command=13, read_file=6, call_mcp_tool=6, edit_file=4, write_file=2
- **castle/mcai-static** (558.7s, 314,170 tok, thinking 19,642): read_file=23, run_command=20, edit_file=2, write_file=1
- **castle/mcai-full** (687.7s, 235,541 tok, thinking 30,717): read_file=24, run_command=16, edit_file=5, write_file=1, manage_task=1
