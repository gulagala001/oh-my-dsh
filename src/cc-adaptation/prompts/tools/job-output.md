Read a job by `job_id`. Streams return new output. Final-output jobs return results after settlement. In a direct tool call, inspect the rendered `[status: ...]` line.
Set `wait: true` to block. The host caps `timeout_ms` for that wait.
Check completion before reporting success. Agent ids and job ids are distinct.
