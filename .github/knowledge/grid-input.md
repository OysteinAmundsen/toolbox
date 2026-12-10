---
domain: grid-input
related: [grid-core, grid-render-pipeline, grid-plugin-selection, grid-plugins-catalog-ui, grid-features]
---

# Grid Input & Pointer — Mental Model

`libs/grid/src/lib/core/internal/`. Pointer modality detection, drag capture/promotion, touch scroll + momentum, and the coarse long-press arbitration policy. Touch-input epic **#302**.

- Keyboard nav / focus / a11y → grid-core.md § focus & a11y.
- Wheel + faux-scrollbar plumbing (`touch-scroll.ts#setupWheelScrollListeners`) → grid-render-pipeline.md § virtualization-manager.
- Consumer plugins: Selection, ContextMenu → grid-plugin-selection.md; reorder/DnD → grid-plugins-catalog-ui.md.

Read order for "my gesture doesn't fire on touch": long-press priority policy (is another handler claiming it?) → pointer-drag promotion FLOW → pointer-modality.

## pointer-modality (`core/internal/pointer-modality.ts`)

- OWNS: `PointerModality` (`'fine' | 'coarse'`), `getPrimaryPointer()`, `onPointerModalityChange(cb)`. **NOT exported from `public.ts`** — internal. `@since 3.5.0`; infra for touch-input epic #302 (#307). Tests: `pointer-modality.spec.ts`.
- INVARIANT: one lazily-created shared `MediaQueryList` for `(pointer: coarse)` — a single OS listener regardless of subscriber count; unsubscribe idempotent (`removed` flag). SSR / happy-dom safe: guard `typeof globalThis.matchMedia !== 'function'` → `'fine'`, and fall back to legacy `addListener`.
- RULE: plugins and features MUST use this module, not `matchMedia` directly.

## pointer-drag (`core/internal/pointer-drag.ts`)

- OWNS: `startPointerDrag(startEvent, captureTarget, handlers, options?) => cancelFn`, `PointerDragHandlers` (`onMove`, `onEnd`, `onPromote?`, `onCancel?`), `PointerDragOptions` (`threshold?`, `longPressDuration?`, `longPressSlop?` default 8). **NOT in `public.ts`** — internal. `@since 3.5.0`; #303 created it (not #228), generic for #228 DnD reuse.
- INVARIANT: `setPointerCapture` ONLY — no `document`/`window` `pointermove`/`pointerup`; sole exception is a capture-phase `document` `keydown` for Escape-to-abort. Capture survives virtualization re-renders that would detach the drag source.
- INVARIANT: capture is claimed at **promotion**, never on `pointerdown` — a captured pointer retargets `mouseup`/`click`/`dblclick` to the capture element, killing every `closest()`-based click feature (broke dblclick-to-edit in #303). Capture failure at promotion → `cancel()`.
- INVARIANT: `captureTarget` must be a stable element (the resize _handle_, not the header cell); `ResizeController.start` takes a 4th param `captureTarget?: Element`. Re-entrancy guarded by a module-level `WeakMap<Element, Set<number>>` of active pointerIds. `touch-action: none` is set on the target only inside `onPromote` (never on `pointerdown`, else swipe-to-scroll is swallowed), restored in `onEnd`/`onCancel`.
- INVARIANT (#851): `onCancel(event?)` receives the cancelling `PointerEvent` for pointer release/move/cancel/capture loss. A claimed press MUST settle through `onCellMouseUp` before clearing `dragState`; a fine-pointer move with `startButtons != 0` and `buttons === 0` cancels the gesture instead of promoting it. Tests: `event-delegation.spec.ts`, `pointer-drag.spec.ts`.
- INVARIANT: `buildCellMouseEvent` falls back to `document.elementFromPoint` whenever the resolved target has no `[data-col]` ancestor — not merely when outside `renderRoot`, since capture retargets moves to `renderRoot` itself and every move then reports the anchor cell.
- FLOW (promotion): no threshold/long-press → synchronous; `threshold > 0` → first move past distance; `longPressDuration > 0` → timer, and an earlier move beyond `longPressSlop` **cancels the drag** (it was a scroll). `onPromote` fires at all three sites.
- DECIDED (#303, Jul 2026): fine-vs-coarse uses per-event `e.pointerType` (`touch`/`pen` → coarse, `mouse` → fine), not `getPrimaryPointer()`. WHY: hybrid devices (Surface) report `(pointer: coarse)` while a mouse is in use; `getPrimaryPointer()` is only the fallback for synthetic events lacking `pointerType`.
- Consumers: `resize.ts` (column resize), `plugins/shell/shell.ts` (tool-panel splitter), `event-delegation.ts` (cell-range paint, `LONG_PRESS_MS = 400` coarse, `DRAG_THRESHOLD_PX = 3` fine — the threshold keeps plain clicks from capturing). Tests: `pointer-drag.spec.ts` (24), `resize.spec.ts` (8); happy-dom does not route pointer capture, so specs MUST stub `setPointerCapture`/`hasPointerCapture`/`releasePointerCapture` on the capture target and dispatch pointer events **directly on it**.
- INVARIANT: `handlePointerDown` returns early for any non-primary **mouse** button (`e.button !== 0 && pointerType === 'mouse'`), so plugin `onCellMouseDown` NEVER sees a right-click in a browser — `button === 2` branches there are dead code that only unit tests reach (one shipped in Selection until #541). Context-menu behavior MUST hang off the `contextmenu` path (`ContextMenuPlugin`), which every invocation — mouse, long-press, Shift+F10, ContextMenu key — shares.

## touch scroll (`core/internal/touch-scroll.ts`)

- OWNS: `setupTouchScrollListeners` (one-finger pan → `fauxScrollbar.scrollTop` / `scrollArea.scrollLeft`, boundary hand-off to the page), `startMomentumScroll` (rAF glide, friction 0.95 per 16 ms). Native compositor touch scroll is OFF: `touch-action: none` on `.tbw-grid-content`/`.rows-viewport`/`.faux-vscroll` (build-css.md, #307).
- DECIDED (Nov 2026, maintainer): keep JS-driven touch scroll; NOT a candidate "improvement" to switch to native/compositor touch scrolling. WHY: perceived > measured performance (development-principles.instructions.md trade-off rules); native async scroll can outrun the row recycler and flash blank rows (AG Grid's failure mode), while the JS path renders before it moves. Revisit only with evidence that a native path is blank-free on 1M rows + heavy renderers.
- TENSION: the JS path is main-thread bound, so long tasks (heavy renderers) stall the glide where compositor scroll would not. Mitigate by keeping the scroll render path cheap, not by going native.
- DECIDED (#708): momentum displacement scales with elapsed time (`velocity * elapsed`) and frame gaps are capped at 50 ms. WHY: equal time-based displacement across 30/60/120 Hz without late-rAF jumps. `touch-scroll.ts`, `touch-scroll.spec.ts`.
- INVARIANT (#850): RTL horizontal scroll ranges are signed (`-maxScroll` to `0`); edge and touch/wheel boundary checks MUST use the grid element's resolved direction instead of LTR-only `0`/`positive max` comparisons.
- INVARIANT (#852): listener setup and grid disconnect MUST clear touch gesture state, including `activePointerId`; stale pointer ids must not block later touch gestures after teardown or DOM listener re-creation.

## long-press priority policy (#307 / touch-input epic #302)

- DECIDED (#307, Jul 2026; implemented #303/#304/#306): coarse long-press order — (1) **header → column header menu** (blocked on #270; falls through to context menu); (2) **row + `SelectionPlugin` `mode: 'row'` → selection mode** (#304); (3) **cell + `SelectionPlugin` `mode: 'cell'|'range'` → range paint** (#303); (4) **otherwise → `ContextMenuPlugin`** (#306). Every future long-press handler MUST honour it — see `apps/docs/src/content/docs/grid/guides/touch-input.mdx` and the `ContextMenuPlugin` JSDoc.
- DECIDED (#306): the fallback is **passive, not a polyfill** — browsers already synthesise `contextmenu` from long-press, so `ContextMenuPlugin` needs no touch code. `handlePointerDown`'s `onPromote` calls `suppressNextContextMenu(renderRoot)` **only when `dispatchDown()` returned true** (a plugin claimed the press), so the default is correct without per-plugin opt-in. `core/internal/event-delegation.ts`.
- INVARIANT: `suppressNextContextMenu` is one-shot and time-boxed (`CONTEXT_MENU_SUPPRESS_MS = 700` vs browser synthesis ~500 ms), registered on `document` **capture phase** so it precedes `ContextMenuPlugin`'s listener (on `.tbw-grid-root`), and removes itself on first event _or_ timeout. It MUST NOT latch — a later right-click must still open the menu. 5 tests in `event-delegation.spec.ts` → `describe('long-press → contextmenu priority (#306)')`; real-browser timing only in `e2e/tests/touch-input.spec.ts` (unrun; happy-dom never synthesises `contextmenu` from touch).
