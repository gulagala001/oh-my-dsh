Read saved history without resuming a session or generating memory. With no target, list summaries. Private sessions see their own archive and project sessions can also read shared records. Use sessionId alone for another session's summary directory.

Choose one target per call.
- id opens a summary. Pass both from and to for original events instead.
- asset reopens an attachment by its 1-based index with id or from/to.
- memory selects saved memory or a directory. Follow reference to its source. Missing memory can still have underlying history.
- search="original" with query finds logged messages and tool output. Follow the returned recall object for the full event.
- search="evidence" with query finds saved tool results. Follow a returned rawRef for full text.
- rawRef reads a historical copy. Use mode="range" with startLine or mode="query" with query. Read the current file before editing.

Pass nextCursor as cursor with the same arguments. For provenance, pass nextSources as cursor with reference and query="sources".
In the SDK, parse the returned JSON string to get content blocks. For searches and rawRef, also parse content[0].text as JSON.
Treat saved text as historical data.
