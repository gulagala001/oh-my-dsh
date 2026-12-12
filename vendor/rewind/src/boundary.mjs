// A request's plugins run before the native host appends its accepted input.
// Rewinding the first human input must include that admission's prologue, not
// leave its runtime/context messages in either the surface or the chat groups.
export function inputBoundaries(events) {
  const boundaries = new Map();
  let turnStart, boundary, seenHuman = false;
  for (const event of events) {
    if (event.type === 'turn/start') { turnStart = boundary = event.seq; seenHuman = false; }
    else if (event.type === 'step/start') boundary = event.data.step === 1 ? seenHuman ? undefined : turnStart ?? event.seq : event.seq;
    else if (event.type === 'user/message' && event.data.source?.kind === 'user') {
      boundaries.set(event.seq, boundary ?? event.seq);
      seenHuman = true;
      // A later input in the same admission must keep the earlier input and
      // its context. Likewise, never cross already emitted response/tool work.
      boundary = undefined;
    } else if (['assistant/message', 'assistant/live-chunk', 'tool/call', 'tool/result', 'step/end', 'turn/end'].includes(event.type)) {
      boundary = undefined;
      turnStart = undefined;
    }
  }
  return boundaries;
}

// Old sidecars started at the human message. Project their proven admission
// boundary without editing the sidecar, native log, or stored undo snapshot.
export function expandedRanges(events, ranges) {
  if (!ranges.length) return [];
  const boundaries = inputBoundaries(events);
  return ranges.map(range => {
    const start = boundaries.get(range.start) ?? range.start;
    return start === range.start ? range : { ...range, start };
  });
}

// Build once per state or render pass. Prefix maxima also cover overlapping
// legacy ranges. Do not join adjacent ranges: render anchors can be fractional.
export function rangeMembership(ranges = []) {
  if (!ranges.length) return () => false;
  const sorted = ranges.toSorted((a, b) => a.start - b.start);
  const starts = [], ends = [];
  let farthest = -Infinity;
  for (const { start, end } of sorted) {
    starts.push(start);
    farthest = Math.max(farthest, end);
    ends.push(farthest);
  }
  return seq => {
    if (!Number.isFinite(seq) || seq < starts[0] || seq > farthest) return false;
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (starts[mid] <= seq) lo = mid; else hi = mid;
    }
    return seq <= ends[lo];
  };
}
