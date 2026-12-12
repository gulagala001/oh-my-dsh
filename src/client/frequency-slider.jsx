import React, { useState } from 'react';
import { frequencyBand } from '../frequency.mjs';

export function FrequencySlider({ value = frequencyBand.defaultK, disabled, onCommit }) {
  const [draft, setDraft] = useState(null);
  const low = draft ?? value;
  const label = `${low}–${low + frequencyBand.width}K`;
  // The browser fires change on release (also for keyboard/assistive input).
  // React's onChange alone would persist every pixel of a drag.
  return <div style={{ display: 'grid', gap: 4, width: '100%', paddingBlock: 6 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <small>高频</small><strong>目标 {label}</strong><small>低频</small>
    </div>
    <input type="range" aria-label="压缩检查频率" aria-valuetext={label} style={{ margin: 0, width: '100%' }}
      min={frequencyBand.min} max={frequencyBand.max} step={1} value={low} disabled={disabled}
      onChange={e => setDraft(e.currentTarget.valueAsNumber)}
      ref={node => {
        if (!node) return;
        node.onchange = () => {
          const next = node.valueAsNumber;
          setDraft(null);
          if (!disabled && next !== value) onCommit(next);
        };
      }}
      onPointerCancel={() => setDraft(null)}/>
  </div>;
}
