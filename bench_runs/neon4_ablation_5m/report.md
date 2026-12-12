# mcai Benchmark Report

- Runner: `agy` (`gemini-4-neon-high`)
- Timeout: 300s (5m)
- Arms: no-tools, litemapy, litemapy-full, mcschematic, mcschematic-full, mcai-blind, mcai-full
- Tasks: piston-door, windmill

## Task: Flush 2x2 Piston Door

| Arm | 2x2 Toggled | Round-Trip | Lever | Changed | Size | Blocks | Lint Err | Time (s) | Tokens | Status |
| --- | :---: | :---: | :---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| no-tools | NO | NO | NO | 0 | 0x0x0 | 0 | 0 | 5.3 | 15,617 | TIMEOUT (No build artifact found at cutoff) |
| litemapy | NO | NO | NO | 0 | 0x0x0 | 0 | 0 | 5.9 | 15,725 | TIMEOUT (No build artifact found at cutoff) |
| litemapy-full | NO | YES | YES | 1 | 10x5x6 | 187 | 0 | 295.6 | 110,069 | TIMEOUT |
| mcschematic | NO | NO | NO | 0 | 0x0x0 | 0 | 0 | 16.8 | 25,686 | TIMEOUT (No build artifact found at cutoff) |
| mcschematic-full | NO | YES | YES | 0 | 10x6x6 | 221 | 0 | 293.5 | 124,260 | TIMEOUT |
| mcai-blind | NO | NO | NO | 0 | 0x0x0 | 0 | 0 | 296.1 | 108,637 | SUCCESS (The first argument must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object. Received type boolean (false)) |
| mcai-full | NO | YES | YES | 1 | 12x5x6 | 237 | 0 | 296.9 | 127,548 | TIMEOUT |

## Task: Modern Windmill

| Arm | Blocks | Unique Blk | Size | Lint Err | Time (s) | Turns | Tokens | Status |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| no-tools | 24774 | 48 | 67x84x65 | 0 | 288.9 | 1 | 114,585 | SUCCESS |
| litemapy | 22131 | 50 | 71x89x64 | 0 | 217.2 | 1 | 81,119 | TIMEOUT |
| litemapy-full | 9159 | 63 | 47x64x46 | 0 | 300 | 1 | 114,705 | TIMEOUT |
| mcschematic | 10746 | 53 | 65x86x57 | 0 | 288.8 | 1 | 104,020 | TIMEOUT |
| mcschematic-full | 8444 | 50 | 45x64x37 | 0 | 297.7 | 1 | 134,143 | SUCCESS |
| mcai-blind | 11510 | 52 | 55x84x47 | 2 | 299.2 | 1 | 111,005 | TIMEOUT |
| mcai-full | 6813 | 49 | 52x73x37 | 0 | 259.1 | 1 | 105,846 | SUCCESS |

## Tool Usage Breakdown

- **piston-door/no-tools** (5.3s, 15,617 tok, thinking 438): run_command=1
- **piston-door/litemapy** (5.9s, 15,725 tok, thinking 401): run_command=1
- **piston-door/litemapy-full** (295.6s, 110,069 tok, thinking 26,001): run_command=13, write_file=2, read_file=2
- **piston-door/mcschematic** (16.8s, 25,686 tok, thinking 405): run_command=3
- **piston-door/mcschematic-full** (293.5s, 124,260 tok, thinking 27,759): run_command=17, read_file=3, write_file=1, edit_file=1
- **piston-door/mcai-blind** (296.1s, 108,637 tok, thinking 40,726): run_command=2, write_file=1, read_file=1
- **piston-door/mcai-full** (296.9s, 127,548 tok, thinking 25,363): run_command=17, read_file=3, write_file=2, edit_file=1
- **windmill/no-tools** (288.9s, 114,585 tok, thinking 13,683): run_command=6, write_file=2
- **windmill/litemapy** (217.2s, 81,119 tok, thinking 9,118): run_command=5, write_file=2, read_file=1
- **windmill/litemapy-full** (300s, 114,705 tok, thinking 9,956): run_command=7, read_file=4, write_file=2, edit_file=1
- **windmill/mcschematic** (288.8s, 104,020 tok, thinking 13,124): run_command=5, write_file=2, edit_file=1, read_file=1
- **windmill/mcschematic-full** (297.7s, 134,143 tok, thinking 10,243): run_command=19, read_file=10, write_file=2, edit_file=1
- **windmill/mcai-blind** (299.2s, 111,005 tok, thinking 18,063): run_command=5, write_file=2, edit_file=1
- **windmill/mcai-full** (259.1s, 105,846 tok, thinking 9,237): run_command=8, read_file=7, write_file=2
