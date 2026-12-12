Link evidence to task IDs. Prefer tests that expose the relevant failure using the project's runner and dependencies. Explain gaps in coverage.
- `view` lists tasks, completion and evidence.
- `link` takes `links`. For a test supply `task`, `kind: "test"`, `path` and optionally `cmd`. For `kind: "text"` supply `task`, `note` with observed output or location and `reason` stronger evidence is unavailable.
- `run` executes linked tests, optionally filtered by `tasks`. Stored commands override the default runner. Check PASS, FAIL or TIMEOUT and the output.
- `unlink` drops obsolete link IDs and keeps their files.
