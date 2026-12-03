/**
 * Editor Wiring Helpers
 *
 * Pure functions for wiring up commit/cancel handlers on editor components.
 * Extracted from GridAdapter to enable unit testing without Angular DI.
 *
 * @internal
 */

// #region subscribeToOutput

/**
 * Subscribes to an Angular output on a component instance.
 * Works with both EventEmitter and OutputEmitterRef (signal outputs).
 *
 * @param instance - The component instance (as a plain record)
 * @param outputName - Name of the output property
 * @param callback - Callback to invoke when the output emits
 * @returns `true` if the output was found and subscribed, `false` otherwise
 * @internal
 */
export function subscribeToOutput<T>(
  instance: Record<string, unknown>,
  outputName: string,
  callback: (value: T) => void,
): boolean {
  const output = instance[outputName];
  if (!output) return false;

  // Check if it's an Observable-like (EventEmitter or OutputEmitterRef)
  if (typeof (output as { subscribe?: unknown }).subscribe === 'function') {
    (output as { subscribe: (fn: (v: T) => void) => void }).subscribe(callback);
    return true;
  }
  return false;
}

// #endregion

// #region createEditorWiring

/**
 * DOM event `BaseGridEditor.commitValue()` dispatches for the adapter's auto-wiring.
 *
 * Deliberately NOT `commit`: Angular's `(commit)` template binding on a component
 * host also attaches a native DOM listener, so a `commit` CustomEvent would reach
 * the consumer's handler as the raw event object (#817).
 * @internal
 */
export const EDITOR_COMMIT_EVENT = 'tbw-editor-commit';

/**
 * DOM event `BaseGridEditor.cancelEdit()` dispatches for the adapter's auto-wiring.
 * @internal
 */
export const EDITOR_CANCEL_EVENT = 'tbw-editor-cancel';

/** @internal */
export interface EditorWiring<TValue> {
  /** Commit through an explicit callback (Angular output or template `onCommit`). */
  onCommit: (value: TValue) => void;
  /** Cancel through an explicit callback (Angular output or template `onCancel`). */
  onCancel: () => void;
  /** Listen for the auto-wiring DOM events (and plain `commit`/`cancel` from third-party editors). */
  listen: (host: HTMLElement) => void;
}

/**
 * Create deduplicated commit/cancel wiring for an editor.
 *
 * `BaseGridEditor` emits its Angular output AND dispatches a DOM event in the same
 * synchronous turn, and a composed editor (a `BaseGridEditor` forwarding an inner one's
 * `(commit)` through its own `commitValue`) dispatches one event per level, outermost first.
 * Within one turn:
 * - an explicit call (output subscription or a template binding such as
 *   `(commit)="onCommit($event)"`) suppresses every DOM event, so the explicit value wins;
 * - a DOM event suppresses later DOM events from editors nested inside its target, so a
 *   forwarding (possibly transforming) wrapper's value wins.
 *
 * @param commit - Callback to invoke when committing a value
 * @param cancel - Callback to invoke when cancelling the edit
 * @internal
 */
export function createEditorWiring<TValue>(commit: (value: TValue) => void, cancel: () => void): EditorWiring<TValue> {
  // Per-turn state; only events dispatched in the same turn are echoes, never later ones.
  let explicitCommit = false;
  const committedTargets: Node[] = [];
  let cancelled = false;
  let resetQueued = false;
  const queueReset = () => {
    if (resetQueued) return;
    resetQueued = true;
    queueMicrotask(() => {
      resetQueued = false;
      explicitCommit = false;
      committedTargets.length = 0;
      cancelled = false;
    });
  };

  const onCommit = (value: TValue) => {
    explicitCommit = true;
    queueReset();
    commit(value);
  };
  const onCancel = () => {
    cancelled = true;
    queueReset();
    cancel();
  };

  const handleCommitEvent = (e: Event) => {
    e.stopPropagation();
    const target = e.target as Node;
    if (explicitCommit || committedTargets.some((t) => t !== target && t.contains(target))) return;
    committedTargets.push(target);
    queueReset();
    commit((e as CustomEvent<TValue>).detail);
  };
  const handleCancelEvent = (e: Event) => {
    e.stopPropagation();
    if (cancelled) return;
    cancelled = true;
    queueReset();
    cancel();
  };

  const listen = (host: HTMLElement) => {
    host.addEventListener(EDITOR_COMMIT_EVENT, handleCommitEvent);
    host.addEventListener(EDITOR_CANCEL_EVENT, handleCancelEvent);
    // Fallback for editors without Angular outputs (e.g. third-party web components).
    host.addEventListener('commit', handleCommitEvent);
    host.addEventListener('cancel', handleCancelEvent);
  };

  return { onCommit, onCancel, listen };
}

// #endregion

// #region wireEditorCallbacks

/**
 * Wire up commit/cancel handlers for an editor component.
 *
 * Supports both Angular outputs and DOM CustomEvents. When both fire
 * (the BaseGridEditor pattern), the callback runs once.
 *
 * @param hostElement - The host DOM element for the editor
 * @param instance - The component instance (as a plain record)
 * @param commit - Callback to invoke when committing a value
 * @param cancel - Callback to invoke when cancelling the edit
 * @internal
 */
export function wireEditorCallbacks<TValue>(
  hostElement: HTMLElement,
  instance: Record<string, unknown>,
  commit: (value: TValue) => void,
  cancel: () => void,
): void {
  const wiring = createEditorWiring(commit, cancel);
  subscribeToOutput(instance, 'commit', wiring.onCommit);
  subscribeToOutput(instance, 'cancel', wiring.onCancel);
  wiring.listen(hostElement);
}

// #endregion
