# Evals

Measures how good an agent's builds are when it uses the tools and prompt the mod ships.

Each task is worded the way a player would ask. The agent works in an empty folder with the same prompt and `./mcai` the mod gives it, and cannot read this repo, past chats, other runs, or earlier results (`sandbox.ts`: bubblewrap on Linux, sandbox-exec on a Mac). `Rig.java` then runs the finished build in the real game server and measures it. What the agent says about its own build is never used.

```sh
bun evals/run.ts --label NAME              # tasks we tune against
bun evals/run.ts --label NAME --held-out   # tasks only used to confirm a change
bun evals/report.ts NAME [OTHER]           # results, or a comparison
```

- Prompts say only what a player would type. If scoring needs more, such as which chest is the input, the scorer works it out from the reply (`hands.ts`) instead of the prompt asking for it.
- `--ref` runs the tools from any commit. `--bare` drops the tool descriptions, to check they earn their place.
- Only the first answer counts. The agent is never asked to try again.
- One build beats another only if it is at least as good on every measure and clearly better on one. There are no weights to argue about.
- How many agents run at once is matched to the machine. `--jobs` overrides it.
- Workspaces and transcripts are in `~/.mcai/evals/runs/`. Scores are in `evals/results/`.

## Changing things

Change the tools and environment, not a list of dos and don'ts. No change may name a farm, block, or trick from a task. Keep a change only if the held-out tasks hold up too, and remove things that make no difference.
