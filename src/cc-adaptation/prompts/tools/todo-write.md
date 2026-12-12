Track distinct requirements for multi-step work. Skip trivial tasks and conversation. During plan mode, follow the plan-mode instructions instead.

- `excerpt` creates tasks. Copy outer `from` and `to` from one user message. Each task needs a title and its own `anchor` with `from` and `to` inside the quote. Anchors may overlap or reuse it. Matching ignores punctuation, symbols and whitespace.
- `view` lists IDs and excerpts. `transcript` gives verbatim messages. Set `msg` to disambiguate.
- `add` anchors tasks to existing excerpts. `edit` takes task IDs. Only changes to titles or anchors clear completion and verification links.
- `check` takes `updates` such as `[{"id":"T1","done":true}]`. Keep incomplete or failing tasks open. Reopen defects.
- `remove` retires superseded, irrelevant or impossible tasks. Explain why and preserve the full requested scope.
- `pause_turn` suspends Todo and verification continuation reminders for this turn only when the user asks to stop or all progress requires input or external change. Give a concrete `reason`, resumption condition and remaining work, then end the response. Tasks, evidence, and reminder settings persist. Jobs and goals continue.
