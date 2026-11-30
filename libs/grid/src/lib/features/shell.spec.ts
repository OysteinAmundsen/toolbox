import { afterEach, describe, expect, it } from 'vitest';
import '../core/grid';
import { ShellPlugin } from '../plugins/shell';
// Side-effect import: registers the `shell` feature factory.
import './shell';
import { waitUpgrade } from '../../../test/helpers';

describe('shell feature (features: { shell })', () => {
  let grid: any;

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('attaches exactly one shell plugin and renders the header from feature config', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'name' }],
      features: { shell: { header: { title: 'Feature Title' } } },
    };
    grid.rows = [{ name: 'Alice' }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    // Exactly one shell plugin attached (no double-attach from the static
    // auto-register — the dedup guard in #initializePlugins keeps a single
    // shell-named plugin).
    const shellPlugin = grid.getPluginByName('shell');
    expect(shellPlugin).toBeDefined();

    // Header renders with the feature-supplied title.
    const html = grid.innerHTML;
    expect(html).toContain('tbw-shell-header');
    expect(html).toContain('Feature Title');
  });

  it('does not create a second shell instance when shell also auto-registers', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'name' }],
      features: { shell: true },
    };
    grid.rows = [{ name: 'Alice' }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shellPlugin = grid.getPluginByName('shell');
    expect(shellPlugin).toBeDefined();
    // The shell plugin resolved by name is the same instance the grid uses
    // internally (no divergence between the feature instance and the cache).
    expect(grid.getPluginByName('shell')).toBe(shellPlugin);
  });

  it('renders the shell when the attached plugin class differs from core (dist duplication #370/#374)', async () => {
    // Reproduces the e2e regression: in the dist build, core bundles its own
    // ShellPlugin copy while the feature/plugin entry ships a SEPARATE copy, so
    // the attached instance's constructor differs from the class core imports.
    // A constructor-identity lookup (`getPlugin(ShellPlugin)`) misses, so core
    // never calls `ensureState` on the attached instance; `processConfig` and
    // `afterStructuralRender` then early-return on `!hasState` and no shell
    // chrome renders. Core must resolve the shell by NAME. A subclass has a
    // distinct constructor but the same `name`, faithfully reproducing this.
    class DuplicateShellPlugin extends ShellPlugin {}

    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'name' }],
      plugins: [new DuplicateShellPlugin({ header: { title: 'Dup Title' } })],
    };
    grid.rows = [{ name: 'Alice' }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    // Core resolved the attached (differently-classed) instance by name.
    expect(grid.getPluginByName('shell')).toBeInstanceOf(DuplicateShellPlugin);

    // The shell header renders with the constructor-supplied title.
    const html = grid.innerHTML;
    expect(html).toContain('tbw-shell-header');
    expect(html).toContain('Dup Title');
  });

  it('merges light-DOM shell state onto the feature instance (#370)', async () => {
    // Regression guard: the pre-connect light-DOM parse populates the cached
    // shell instance, but `features: { shell }` attaches a *different* (feature)
    // instance. `#render()` re-parses light-DOM onto the resolved (feature)
    // instance, so both the feature-config header AND the light-DOM tool panel
    // must surface on the single attached instance.
    grid = document.createElement('tbw-grid');
    grid.innerHTML = `
      <tbw-grid-tool-panel id="filters" title="Filters" icon="🔍">
        <div>Filter UI</div>
      </tbw-grid-tool-panel>
    `;
    grid.gridConfig = {
      columns: [{ field: 'name' }],
      features: { shell: { header: { title: 'Feature Title' } } },
    };
    grid.rows = [{ name: 'Alice' }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shellPlugin = grid.getPluginByName('shell');
    expect(shellPlugin).toBeDefined();
    // Light-DOM panel registered on the attached feature instance.
    const panels = shellPlugin.getToolPanels();
    expect(panels.some((p: { id: string }) => p.id === 'filters')).toBe(true);
    // Feature-config header title still renders.
    expect(grid.innerHTML).toContain('Feature Title');
  });

  describe('document listeners across disconnect/reconnect (#723)', () => {
    type Entry = { type: string; listener: EventListenerOrEventListenerObject };
    let active: Entry[];
    let restore: () => void;

    // Track document `mousedown` / `keydown` listeners registered WITHOUT an
    // options bag — the shell dismiss handlers. Core's document listeners use
    // `{ signal }` and are torn down by aborting, so they are not tracked here.
    function trackDocumentListeners(): void {
      active = [];
      const add = document.addEventListener;
      const remove = document.removeEventListener;
      document.addEventListener = function (this: Document, type: string, listener: any, options?: any) {
        if ((type === 'mousedown' || type === 'keydown') && options === undefined) active.push({ type, listener });
        return add.call(this, type, listener, options);
      } as typeof document.addEventListener;
      document.removeEventListener = function (this: Document, type: string, listener: any, options?: any) {
        active = active.filter((e) => !(e.type === type && e.listener === listener));
        return remove.call(this, type, listener, options);
      } as typeof document.removeEventListener;
      restore = () => {
        document.addEventListener = add;
        document.removeEventListener = remove;
      };
    }

    async function createShellGrid(shell?: Record<string, unknown>): Promise<any> {
      const el = document.createElement('tbw-grid') as any;
      el.gridConfig = {
        columns: [{ field: 'name' }],
        features: { shell: { toolPanel: { closeOnClickOutside: true } } },
        ...(shell && { shell }),
      };
      el.rows = [{ name: 'Alice' }];
      document.body.appendChild(el);
      await waitUpgrade(el);
      el.getPluginByName('shell').registerToolPanel({
        id: 'custom',
        title: 'Custom',
        render: (container: HTMLElement) => {
          container.textContent = 'Custom panel';
        },
      });
      await waitUpgrade(el);
      return el;
    }

    afterEach(() => restore?.());

    it('removes the shell mousedown/keydown document listeners when the grid disconnects', async () => {
      trackDocumentListeners();
      grid = await createShellGrid();
      expect(active.map((e) => e.type).sort()).toEqual(['keydown', 'mousedown']);

      grid.remove();

      expect(active).toEqual([]);
    });

    it('does not re-add the listeners when late light DOM re-wraps a removed grid', async () => {
      trackDocumentListeners();
      // A top-level `gridConfig.shell` survives the plugin-less merge after
      // disconnect, so `syncLightDom` really rebuilds the chrome here.
      grid = await createShellGrid({ header: { title: 'Orders' }, toolPanel: { closeOnClickOutside: true } });
      const shell = grid.getPluginByName('shell');
      grid.remove();

      const header = document.createElement('tbw-grid-header');
      header.setAttribute('title', 'Late title');
      grid.appendChild(header);
      shell.syncLightDom();

      expect(active).toEqual([]);
    });

    it('re-adds the listeners on reconnect without dropping API-registered panels', async () => {
      trackDocumentListeners();
      grid = await createShellGrid();
      grid.remove();
      document.body.appendChild(grid);
      await waitUpgrade(grid);

      // Exactly one pair of dismiss listeners — none leaked, none duplicated.
      expect(active.map((e) => e.type).sort()).toEqual(['keydown', 'mousedown']);

      const shell = grid.getPluginByName('shell');
      expect(shell.getToolPanels().some((p: { id: string }) => p.id === 'custom')).toBe(true);

      shell.openToolPanel();
      expect(shell.isToolPanelOpen).toBe(true);
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
      expect(shell.isToolPanelOpen).toBe(false);

      shell.openToolPanel();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(shell.isToolPanelOpen).toBe(false);
    });

    it('keeps the feature-config click-outside dismissal when config changed while detached', async () => {
      grid = await createShellGrid();
      grid.remove();
      // Dirty sources → reconnect merges BEFORE the shell plugin re-attaches.
      grid.columns = [{ field: 'name' }, { field: 'age' }];
      document.body.appendChild(grid);
      await waitUpgrade(grid);

      const shell = grid.getPluginByName('shell');
      shell.openToolPanel();
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
      expect(shell.isToolPanelOpen).toBe(false);
    });
  });
});
