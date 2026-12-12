Run PowerShell in a fresh `pwsh` process. Pass `workdir` each time. Directory changes, variables and functions expire after the call. Use Windows paths, `$env:NAME` and the managed `$env:DSH_*` values.
- Before moving or deleting, verify the resolved absolute target path.
- Variable names are case-insensitive. `$home` aliases read-only `$HOME`. Use task-specific names.
- A nonzero exit is reported as `[exit code: N]`. After interruption, code 1 can indicate termination. Follow the full-output path for truncated output.
- Set `run_in_background` to `true` for long work while independent steps remain. Keep the job id and collect with `job_output`. Never rerun a command to check progress.
- Only after a denial, if approval is available, retry the same command once with the narrowest sufficient `sandbox_permissions` and concrete `justification`. Respect denied or disabled approval.
