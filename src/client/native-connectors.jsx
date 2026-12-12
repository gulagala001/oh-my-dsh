import React, { useState } from 'react';
import { Button, Modal } from './native-controls.jsx';
import { apply, inject } from '../../plugins/dsh-extensions/src/client/index.jsx';

// Only redirect the embedded page. The native manager owns profile servers,
// account authorization and imports; OMD retains mcp.json and per-tool switches.
export function bindMcpPage(slots, options, Page, translate) {
  const actions = 'connectors.actions', custom = 'connectors.custom';
  function FileServers() {
    const [open, setOpen] = useState(false);
    return <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>mcp.json</Button>
      <Modal open={open} title="MCP · mcp.json" closeLabel={translate('close')} onClose={() => setOpen(false)}
        className="dshx-modal dshx-modal-wide"><Page/></Modal>
    </>;
  }
  let fallback = slots.register(options, Page), stopping = false;
  const off = slots.inject(actions, () => {
    let removeAction;
    const sync = () => {
      if (stopping) return;
      const available = slots.entriesOfSlot(custom).length > 0;
      if (available && !removeAction) {
        removeAction = slots.register({ name: actions, id: 'omd-mcp-file', order: 20 }, FileServers);
        fallback?.(); fallback = undefined;
      } else if (!available && removeAction) {
        fallback = slots.register(options, Page);
        removeAction(); removeAction = undefined;
      }
    };
    const unsubscribe = slots.subscribe(custom, sync);
    sync();
    return () => {
      unsubscribe(); removeAction?.();
      if (!stopping && !fallback) fallback = slots.register(options, Page);
    };
  });
  return () => { stopping = true; off(); fallback?.(); };
}

// The standalone extension and the bundle lease one window contribution. Route
// its registration at that boundary, never modify the shared SlotCore.
export const embeddedExtensions = {
  inject,
  apply(ctx) {
    const slots = ctx.slots;
    return apply({
      effect: fn => ctx.effect(fn), locale: ctx.locale,
      slots: {
        inject: (key, setup) => slots.inject(key, setup),
        register: (options, component) => options.name === 'plugins.tab' && options.id === 'dsh-extensions.mcp'
          ? bindMcpPage(slots, options, component, ctx.locale.bind(options.locale))
          : slots.register(options, component),
      },
    });
  },
};
