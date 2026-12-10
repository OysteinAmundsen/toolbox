/**
 * Shadow-aware focus checks shared by plugins that restore focus across DOM rebuilds.
 */

/** `el` holds focus in its own tree (document or shadow root). */
export const isFocused = (el: Element): boolean =>
  el.isConnected && (el.getRootNode() as Document | ShadowRoot).activeElement === el;

/**
 * Focus fell away rather than moving somewhere the user chose: nothing in `el`'s own
 * root is focused, and each ancestor root focuses nothing, `<body>`, or the shadow
 * host on `el`'s path (the retargeted remnant of focus that was inside it).
 */
export const focusWasDropped = (el: Element): boolean => {
  const body = el.ownerDocument.body;
  let pathHost: Element | null = null;
  for (let node: Node = el; ;) {
    const root = node.getRootNode() as Document | ShadowRoot;
    const active = root.activeElement;
    if (active && active !== body && active !== pathHost) return false;
    if (!(root instanceof ShadowRoot)) return true;
    pathHost = node = root.host;
  }
};
