Run a command in a fresh bash process. Set `workdir` each time. Variables, functions and directory changes expire after the call. Prefer dedicated file and search tools.
- Before moving or deleting, verify the resolved absolute target path. Guard computed paths with `${VAR:?}` against empty or unset variables.
- `timeoutMs` is in milliseconds. Non-zero exits are reported as `[exit code: N]`. Follow the full-output path for truncated output.
- Set `run_in_background` to `true` for long work while independent steps remain. Keep the job id and collect with `job_output`. Never rerun a command to check progress.
- Only after a denial, if approval is available, retry the same command with the narrowest sufficient `sandbox_permissions` and a one-sentence `justification`. Respect denied or disabled approval.
