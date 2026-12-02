/**
 * Plugin Manager – hookPriority Tests
 *
 * Verifies that manifest.hookPriority controls the execution order
 * of hooks across plugins, overriding the default array order.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ColumnConfig } from '../types';
import { BaseGridPlugin, type PluginManifest } from './base-plugin';
import { PluginManager } from './plugin-manager';
import type { GridElementRef } from './types';

// #region Test Fixtures

function createMockGrid(): GridElementRef {
  const mock: Partial<GridElementRef> = {
    clientWidth: 800,
    clientHeight: 600,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setAttribute: vi.fn(),
    getAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    rows: [],
    columns: [],
    sourceRows: [],
    _columns: [],
    _visibleColumns: [],
    _focusRow: 0,
    _focusCol: 0,
    disconnectSignal: new AbortController().signal,
    gridConfig: {} as GridElementRef['gridConfig'],
    effectiveConfig: {} as GridElementRef['effectiveConfig'],
    getRowId: () => '1',
    getRow: () => undefined,
    updateRow: vi.fn(),
    updateRows: vi.fn(),
    requestRender: vi.fn(),
    requestRenderWithFocus: vi.fn(),
    requestAfterRender: vi.fn(),
    forceLayout: vi.fn() as unknown as GridElementRef['forceLayout'],
    dispatchEvent: vi.fn(),
    queryPlugins: vi.fn(() => []),
    query: vi.fn(() => []),
    findRenderedRowElement: () => null,
    getAllColumns: () => [],
    showColumn: vi.fn(),
    hideColumn: vi.fn(),
    toggleColumn: vi.fn(),
    isColumnVisible: () => true,
    setColumnVisibility: vi.fn(),
    getPlugin: vi.fn(),
    hasPlugin: vi.fn(() => false),
    registerToolPanel: vi.fn(),
    unregisterToolPanel: vi.fn(),
    getToolPanels: () => [],
    _pluginManager: undefined,
  };
  return mock as GridElementRef;
}

/** Tracks the order in which plugins execute hooks */
const executionOrder: string[] = [];

class PluginA extends BaseGridPlugin {
  readonly name = 'pluginA';
  override processRows(rows: any[]): any[] {
    executionOrder.push('A');
    return rows;
  }
  override afterRender(): void {
    executionOrder.push('A');
  }
  override onKeyDown(_event: KeyboardEvent): boolean {
    executionOrder.push('A');
    return false;
  }
}

class PluginB extends BaseGridPlugin {
  readonly name = 'pluginB';
  override processRows(rows: any[]): any[] {
    executionOrder.push('B');
    return rows;
  }
  override afterRender(): void {
    executionOrder.push('B');
  }
  override onKeyDown(_event: KeyboardEvent): boolean {
    executionOrder.push('B');
    return false;
  }
}

class PluginC extends BaseGridPlugin {
  readonly name = 'pluginC';
  override processRows(rows: any[]): any[] {
    executionOrder.push('C');
    return rows;
  }
  override afterRender(): void {
    executionOrder.push('C');
  }
}

/** Plugin with high priority (runs later) */
class HighPriorityPlugin extends BaseGridPlugin {
  static override readonly manifest: PluginManifest = {
    hookPriority: { processRows: 100, afterRender: 100, onKeyDown: 100 },
  };
  readonly name = 'highPriority';
  override processRows(rows: any[]): any[] {
    executionOrder.push('high');
    return rows;
  }
  override afterRender(): void {
    executionOrder.push('high');
  }
  override onKeyDown(_event: KeyboardEvent): boolean {
    executionOrder.push('high');
    return false;
  }
}

/** Plugin with low (negative) priority (runs earlier) */
class LowPriorityPlugin extends BaseGridPlugin {
  static override readonly manifest: PluginManifest = {
    hookPriority: { processRows: -50, afterRender: -50, onKeyDown: -50 },
  };
  readonly name = 'lowPriority';
  override processRows(rows: any[]): any[] {
    executionOrder.push('low');
    return rows;
  }
  override afterRender(): void {
    executionOrder.push('low');
  }
  override onKeyDown(_event: KeyboardEvent): boolean {
    executionOrder.push('low');
    return false;
  }
}

/** Plugin with per-hook priorities */
class MixedPriorityPlugin extends BaseGridPlugin {
  static override readonly manifest: PluginManifest = {
    hookPriority: { processRows: 50, afterRender: -50 },
  };
  readonly name = 'mixedPriority';
  override processRows(rows: any[]): any[] {
    executionOrder.push('mixed');
    return rows;
  }
  override afterRender(): void {
    executionOrder.push('mixed');
  }
}

// #endregion

describe('PluginManager hookPriority', () => {
  let grid: GridElementRef;
  let manager: PluginManager;

  beforeEach(() => {
    grid = createMockGrid();
    manager = new PluginManager(grid);
    executionOrder.length = 0;
  });

  afterEach(() => {
    manager.detachAll();
  });

  describe('default behavior (no hookPriority)', () => {
    it('should execute hooks in plugin array order', () => {
      manager.attachAll([new PluginA(), new PluginB(), new PluginC()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['A', 'B', 'C']);
    });

    it('should preserve array order for afterRender', () => {
      manager.attachAll([new PluginC(), new PluginA(), new PluginB()]);
      manager.afterRender();
      expect(executionOrder).toEqual(['C', 'A', 'B']);
    });
  });

  describe('hookPriority sorting', () => {
    it('should run lower priority values before higher ones', () => {
      // Attached in order: high, low — but low (-50) should run before high (100)
      manager.attachAll([new HighPriorityPlugin(), new LowPriorityPlugin()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['low', 'high']);
    });

    it('should sort plugins without priority as 0', () => {
      // PluginA (no manifest → priority 0) should run between low (-50) and high (100)
      manager.attachAll([new HighPriorityPlugin(), new PluginA(), new LowPriorityPlugin()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['low', 'A', 'high']);
    });

    it('should apply priority independently per hook', () => {
      // MixedPriority: processRows=50, afterRender=-50
      // PluginA: no priority (0)
      manager.attachAll([new MixedPriorityPlugin(), new PluginA()]);

      manager.processRows([]);
      expect(executionOrder).toEqual(['A', 'mixed']); // 0 < 50

      executionOrder.length = 0;
      manager.afterRender();
      expect(executionOrder).toEqual(['mixed', 'A']); // -50 < 0
    });

    it('should preserve array order for equal priorities', () => {
      // All three have default priority 0 — array order should be preserved
      manager.attachAll([new PluginC(), new PluginA(), new PluginB()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['C', 'A', 'B']);
    });

    it('should work with event hooks that return boolean', () => {
      manager.attachAll([new HighPriorityPlugin(), new LowPriorityPlugin()]);
      const event = { key: 'Enter' } as KeyboardEvent;
      manager.onKeyDown(event);
      expect(executionOrder).toEqual(['low', 'high']);
    });

    it('should order renderRow by priority and stop at the first plugin that handles the row (#508)', () => {
      class CardRenderer extends BaseGridPlugin {
        readonly name = 'card';
        override renderRow(): boolean {
          executionOrder.push('card');
          return true;
        }
      }
      class PlaceholderRenderer extends BaseGridPlugin {
        static override readonly manifest: PluginManifest = { hookPriority: { renderRow: -10 } };
        readonly name = 'placeholder';
        override renderRow(row: { __loading?: boolean }): boolean {
          executionOrder.push('placeholder');
          return row.__loading === true;
        }
      }
      // Attached first, but the lower priority must claim placeholders before it.
      manager.attachAll([new CardRenderer(), new PlaceholderRenderer()]);
      const rowEl = document.createElement('div');

      expect(manager.renderRow({ __loading: true }, rowEl, 0)).toBe(true);
      expect(executionOrder).toEqual(['placeholder']);

      executionOrder.length = 0;
      expect(manager.renderRow({ id: 1 }, rowEl, 1)).toBe(true);
      expect(executionOrder).toEqual(['placeholder', 'card']);
    });

    it('should order orderColumns by priority and chain each result (#604)', () => {
      class Observer extends BaseGridPlugin {
        static override readonly manifest: PluginManifest = { hookPriority: { orderColumns: 100 } };
        readonly name = 'observer';
        seen: string[] = [];
        override orderColumns(columns: readonly ColumnConfig[]): ColumnConfig[] {
          executionOrder.push('observer');
          this.seen = columns.map((c) => c.field);
          return [...columns];
        }
      }
      class Reverser extends BaseGridPlugin {
        readonly name = 'reverser';
        override orderColumns(columns: readonly ColumnConfig[]): ColumnConfig[] {
          executionOrder.push('reverser');
          return [...columns].reverse();
        }
      }
      // Attached first, but priority 100 must run after the default-priority reorder.
      const observer = new Observer();
      manager.attachAll([observer, new Reverser()]);

      manager.orderColumns([{ field: 'a' }, { field: 'b' }]);
      expect(executionOrder).toEqual(['reverser', 'observer']);
      expect(observer.seen).toEqual(['b', 'a']);
    });

    it('should chain windowColumns and return the input untouched without windowing plugins (#603)', () => {
      const input: ColumnConfig[] = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
      expect(manager.windowColumns(input)).toBe(input);

      class DropFirst extends BaseGridPlugin {
        readonly name = 'dropFirst';
        override windowColumns(columns: readonly ColumnConfig[]): readonly ColumnConfig[] {
          executionOrder.push('dropFirst');
          return columns.slice(1);
        }
      }
      class DropLast extends BaseGridPlugin {
        static override readonly manifest: PluginManifest = { hookPriority: { windowColumns: -1 } };
        readonly name = 'dropLast';
        override windowColumns(columns: readonly ColumnConfig[]): readonly ColumnConfig[] {
          executionOrder.push('dropLast');
          return columns.slice(0, -1);
        }
      }
      manager.attachAll([new DropFirst(), new DropLast()]);

      expect(manager.windowColumns(input).map((c) => c.field)).toEqual(['b']);
      expect(executionOrder).toEqual(['dropLast', 'dropFirst']);
    });
  });

  describe('cache invalidation', () => {
    it('should invalidate cache when a new plugin is attached', () => {
      manager.attachAll([new HighPriorityPlugin()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['high']);

      executionOrder.length = 0;
      manager.attach(new LowPriorityPlugin());
      manager.processRows([]);
      expect(executionOrder).toEqual(['low', 'high']);
    });

    it('should invalidate cache on detachAll', () => {
      manager.attachAll([new HighPriorityPlugin(), new LowPriorityPlugin()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['low', 'high']);

      executionOrder.length = 0;
      manager.detachAll();

      // After detaching all, attaching in new order should work
      manager.attachAll([new LowPriorityPlugin(), new HighPriorityPlugin()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['low', 'high']);
    });
  });

  describe('hook filtering', () => {
    it('should only invoke plugins that implement the hook', () => {
      // PluginA has processRows, PluginB has processRows, but a plugin without it should be skipped
      class NoHooksPlugin extends BaseGridPlugin {
        readonly name = 'noHooks';
      }
      manager.attachAll([new PluginA(), new NoHooksPlugin(), new PluginB()]);
      manager.processRows([]);
      expect(executionOrder).toEqual(['A', 'B']);
    });
  });

  // WCAG 2.2 SC 2.4.11 Focus Not Obscured — plugins that paint over the rows
  // viewport report how much space they obscure so keyboard navigation can
  // scroll a focused row clear of them.
  describe('getVerticalScrollOffsets (#449)', () => {
    // Distinct classes: `attachAll` collapses instances sharing a constructor.
    class StickyOverlay extends BaseGridPlugin {
      readonly name = 'stickyOverlay';
      override getVerticalScrollOffsets() {
        return { top: 30, bottom: 0 };
      }
    }
    class BannerOverlay extends BaseGridPlugin {
      readonly name = 'bannerOverlay';
      override getVerticalScrollOffsets() {
        return { top: 12, bottom: 8 };
      }
    }
    class SilentOverlay extends BaseGridPlugin {
      readonly name = 'silentOverlay';
      override getVerticalScrollOffsets() {
        return undefined;
      }
    }
    class SkippingOverlay extends BaseGridPlugin {
      readonly name = 'skippingOverlay';
      override getVerticalScrollOffsets() {
        return { top: 0, bottom: 0, skipScroll: true };
      }
    }

    it('returns zero offsets when no plugin implements the hook', () => {
      manager.attachAll([new PluginA()]);
      expect(manager.getVerticalScrollOffsets()).toEqual({ top: 0, bottom: 0, skipScroll: false });
    });

    it('sums the offsets reported by every overlaying plugin', () => {
      manager.attachAll([new StickyOverlay(), new BannerOverlay(), new SilentOverlay()]);
      expect(manager.getVerticalScrollOffsets()).toEqual({ top: 42, bottom: 8, skipScroll: false });
    });

    it('propagates skipScroll when any plugin asks to suppress the scroll', () => {
      manager.attachAll([new StickyOverlay(), new SkippingOverlay()]);
      expect(manager.getVerticalScrollOffsets(4).skipScroll).toBe(true);
    });

    it('forwards the focused row index to each plugin', () => {
      const spy = vi.fn(() => undefined);
      class SpyPlugin extends BaseGridPlugin {
        readonly name = 'spy';
        override getVerticalScrollOffsets = spy;
      }
      manager.attachAll([new SpyPlugin()]);
      manager.getVerticalScrollOffsets(7);
      expect(spy).toHaveBeenCalledWith(7);
    });
  });

  describe('provided dependencies', () => {
    class ProvidedPlugin extends BaseGridPlugin {
      readonly name = 'provided';
    }
    class NeedsProvided extends BaseGridPlugin {
      static override readonly dependencies = [{ name: 'provided', provide: () => new ProvidedPlugin() }];
      readonly name = 'needsProvided';
    }
    class AlsoNeedsProvided extends BaseGridPlugin {
      static override readonly dependencies = [{ name: 'provided', provide: () => new ProvidedPlugin() }];
      readonly name = 'alsoNeedsProvided';
    }
    class ConditionallyNeedsProvided extends BaseGridPlugin<{ enabled?: boolean }> {
      static override readonly dependencies = [
        {
          name: 'provided',
          provide: () => new ProvidedPlugin(),
          when: (cfg: unknown) => (cfg as { enabled?: boolean }).enabled === true,
        },
      ];
      readonly name = 'conditional';
    }

    const names = () => manager.getPlugins().map((p) => p.name);

    it('attaches a missing dependency once, before its first dependent', () => {
      manager.attachAll([new PluginA(), new NeedsProvided(), new AlsoNeedsProvided()]);
      expect(names()).toEqual(['pluginA', 'provided', 'needsProvided', 'alsoNeedsProvided']);
    });

    it('keeps an explicitly configured instance instead of providing one', () => {
      const explicit = new ProvidedPlugin();
      manager.attachAll([explicit, new NeedsProvided()]);
      expect(names()).toEqual(['provided', 'needsProvided']);
      expect(manager.getPluginByName('provided')).toBe(explicit);
    });

    it('routes the provided instance through the gate', () => {
      const canonical = new ProvidedPlugin();
      const gate = vi.fn((p: BaseGridPlugin) => (p.name === 'provided' ? canonical : p));
      manager.attachAll([new NeedsProvided()], gate);
      expect(gate).toHaveBeenCalledTimes(1);
      expect(manager.getPluginByName('provided')).toBe(canonical);
    });

    it('skips a dependency whose `when` predicate is not satisfied', () => {
      manager.attachAll([new ConditionallyNeedsProvided({ enabled: false })]);
      expect(names()).toEqual(['conditional']);
    });

    it('expands the dependencies of a provided instance recursively', () => {
      class Leaf extends BaseGridPlugin {
        readonly name = 'leaf';
      }
      class Middle extends BaseGridPlugin {
        static override readonly dependencies = [{ name: 'leaf', provide: () => new Leaf() }];
        readonly name = 'middle';
      }
      class Top extends BaseGridPlugin {
        static override readonly dependencies = [{ name: 'middle', provide: () => new Middle() }];
        readonly name = 'top';
      }
      manager.attachAll([new Top()]);
      expect(names()).toEqual(['leaf', 'middle', 'top']);
    });
  });

  describe('soft dependency validation (#919)', () => {
    class Target extends BaseGridPlugin {
      readonly name = 'target';
    }
    class SoftDependent extends BaseGridPlugin {
      static override readonly dependencies = [{ name: 'target', required: false, severity: 'warn' as const }];
      readonly name = 'softDependent';
    }
    class HardDependent extends BaseGridPlugin {
      static override readonly dependencies = [{ name: 'target' }];
      readonly name = 'hardDependent';
    }
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => warn.mockRestore());

    it('does not report a soft dependency listed after its dependent', () => {
      manager.attachAll([new SoftDependent(), new Target()]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('reports a missing soft dependency once every plugin is attached', () => {
      manager.attachAll([new SoftDependent()]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0])).toMatch(/recommends TargetPlugin/);
      expect(manager.getPlugins().map((p) => p.name)).toEqual(['softDependent']);
    });

    it('keeps the attach-time order check for hard dependencies', () => {
      expect(() => manager.attachAll([new HardDependent(), new Target()])).toThrow(/requires TargetPlugin/);
    });
  });
});
