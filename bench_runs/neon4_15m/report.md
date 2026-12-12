# mcai Benchmark Report

- Runner: `agy` (`gemini-4-neon-high`)
- Timeout: 900s (15m)
- Arms: no-tools, litemapy, rcon-mcp, mcai-static, mcai-full
- Tasks: sugarcane, castle

## Task 1: Single-Chunk Auto Sugar Cane Farm

| Arm | Harvested | Eff % | 16x16 | Blocks | Lint Err | Time (s) | Turns | Tokens | Status |
| --- | ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: | --- |
| no-tools | 0 | 0% | NO | 0 | 0 | 871.4 | 1 | 274,509 | TIMEOUT (No build artifact found at cutoff) |
| litemapy | 3 | 100% | YES | 57216 | 0 | 842 | 1 | 256,242 | TIMEOUT |
| rcon-mcp | 44 | 100% | YES | 1708 | 3 | 899.7 | 1 | 330,641 | TIMEOUT |
| mcai-static | 664 | 100% | YES | 57822 | 0 | 637.7 | 1 | 256,540 | SUCCESS |
| mcai-full | 553 | 100% | YES | 56244 | 0 | 854.4 | 1 | 336,189 | SUCCESS |

## Task 2: Intricate Multi-Room Castle

| Arm | Blocks | Unique Blk | Size | Lint Err | Time (s) | Turns | Tokens | Status |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| no-tools | 65469 | 123 | 81x43x81 | 3 | 688.3 | 1 | 253,071 | SUCCESS |
| litemapy | 95199 | 134 | 85x55x85 | 0 | 699.8 | 1 | 247,149 | SUCCESS |
| rcon-mcp | 28795 | 104 | 64x48x64 | 15 | 896.8 | 1 | 325,631 | TIMEOUT |
| mcai-static | 27598 | 89 | 53x36x53 | 0 | 615.5 | 1 | 242,646 | SUCCESS |
| mcai-full | 21749 | 95 | 46x38x45 | 0 | 593.1 | 1 | 216,791 | SUCCESS |

## Tool Usage Breakdown

- **sugarcane/no-tools** (871.4s, 274,509 tok, thinking 100,674): run_command=5, edit_file=4, write_file=1
- **sugarcane/litemapy** (842s, 256,242 tok, thinking 86,436): search_web=16, run_command=6, edit_file=2, write_file=1
- **sugarcane/rcon-mcp** (899.7s, 330,641 tok, thinking 64,198): call_mcp_tool=32, run_command=12, read_file=6, write_file=4, edit_file=2, manage_task=1
- **sugarcane/mcai-static** (637.7s, 256,540 tok, thinking 89,745): run_command=11, read_file=4, write_file=2, edit_file=2
- **sugarcane/mcai-full** (854.4s, 336,189 tok, thinking 76,673): run_command=33, write_file=4, edit_file=4, read_file=3
- **castle/no-tools** (688.3s, 253,071 tok, thinking 30,380): edit_file=16, run_command=9, write_file=4
- **castle/litemapy** (699.8s, 247,149 tok, thinking 36,584): run_command=11, write_file=6, edit_file=4
- **castle/rcon-mcp** (896.8s, 325,631 tok, thinking 32,339): run_command=14, read_file=5, call_mcp_tool=5, edit_file=5, write_file=2
- **castle/mcai-static** (615.5s, 242,646 tok, thinking 16,412): read_file=17, run_command=12, write_file=2, edit_file=1
- **castle/mcai-full** (593.1s, 216,791 tok, thinking 29,703): run_command=18, read_file=8, edit_file=2, write_file=1
