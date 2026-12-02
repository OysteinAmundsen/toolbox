/**
 * Post-terser size passes for the grid library bundles.
 *
 * 1. `oxcPostMinify()` — re-minifies terser's output with oxc-minify. oxc re-mangles
 *    top-level names, turns `const` into `let` and finds a few compressions terser
 *    misses (measured on core `index.js`: −4 kB raw / −0.86 kB gz). It drops the
 *    bundler-generated `/* @__PURE__ *\/` marks, which in these bundles only ever
 *    annotate `new Map/Set/WeakMap()` — constructors consumer bundlers already treat
 *    as side-effect free.
 * 2. `hoistCoreStyles()` — moves the inlined core stylesheet string to the top of
 *    the ES module. At ~23 kB it otherwise sits mid-file and fills most of gzip's
 *    32 kB window, so the JS on either side can no longer reference each other
 *    (measured: −0.7…−0.87 kB gz, byte-identical code otherwise).
 *
 * Both run as `renderChunk` with `order: 'post'`, i.e. after Vite's (unordered)
 * terser `renderChunk`; Rolldown chains the returned sourcemaps.
 */
import MagicString from 'magic-string';
import { minify } from 'oxc-minify';
import { parseSync } from 'oxc-parser';
import type { Plugin } from 'vite';

export function oxcPostMinify(): Plugin {
  return {
    name: 'tbw-oxc-post-minify',
    renderChunk: {
      order: 'post',
      async handler(code, chunk, outputOptions) {
        const esm = outputOptions.format === 'es';
        const result = await minify(chunk.fileName, code, {
          module: esm,
          compress: { target: 'es2022' },
          // Top-level names of a UMD/IIFE wrapper are globals — only mangle them in ESM.
          mangle: { toplevel: esm },
          sourcemap: !!outputOptions.sourcemap,
        });
        if (result.errors.length) {
          this.error(`[oxc-post-minify] ${chunk.fileName}: ${result.errors.map((e) => e.message).join('; ')}`);
        }
        return { code: result.code, map: result.map };
      },
    },
  };
}

/** First characters of the minified core stylesheet (`core/styles/index.ts`). */
const CORE_STYLES_MARKER = '@layer tbw-base,';

interface LiteralNode {
  type: string;
  start: number;
  end: number;
  value?: unknown;
  expressions?: unknown[];
  quasis?: { value: { cooked: string | null } }[];
}

function findStylesLiteral(node: unknown, parent?: string): LiteralNode | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findStylesLiteral(child, parent);
      if (hit) return hit;
    }
    return undefined;
  }
  const n = node as LiteralNode & Record<string, unknown>;
  // A tagged template's quasi is not a standalone value — never lift it.
  if (parent !== 'TaggedTemplateExpression') {
    if (n.type === 'Literal' && typeof n.value === 'string' && n.value.startsWith(CORE_STYLES_MARKER)) return n;
    if (n.type === 'TemplateLiteral' && n.expressions?.length === 0) {
      if (n.quasis?.[0]?.value.cooked?.startsWith(CORE_STYLES_MARKER)) return n;
    }
  }
  for (const key in n) {
    if (key === 'parent') continue;
    const hit = findStylesLiteral(n[key], n.type);
    if (hit) return hit;
  }
  return undefined;
}

/** Shortest identifier that does not occur anywhere in `code` (so it cannot be shadowed). */
function freshName(code: string): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$';
  const taken = new Set(code.match(/[\w$]+/g));
  for (const a of chars) if (!taken.has(a)) return a;
  for (const a of chars) for (const b of chars + '0123456789') if (!taken.has(a + b)) return a + b;
  throw new Error('[hoist-core-styles] no free identifier');
}

export function hoistCoreStyles(): Plugin {
  return {
    name: 'tbw-hoist-core-styles',
    renderChunk: {
      order: 'post',
      handler(code, chunk, outputOptions) {
        // Prepending a `const` to a UMD file would leak a global lexical binding.
        if (outputOptions.format !== 'es' || !code.includes(CORE_STYLES_MARKER)) return null;
        const literal = findStylesLiteral(parseSync(chunk.fileName, code, { sourceType: 'module' }).program);
        if (!literal) this.error(`[hoist-core-styles] ${chunk.fileName}: core stylesheet literal not found`);
        const name = freshName(code);
        const s = new MagicString(code);
        s.move(literal.start, literal.end, 0);
        // Minifiers glue literals to keywords (`return"…"`, `"…"in x`) — pad the identifier.
        const word = /[\w$]/;
        const ref = `${word.test(code[literal.start - 1] ?? '') ? ' ' : ''}${name}${word.test(code[literal.end] ?? '') ? ' ' : ''}`;
        s.appendLeft(literal.start, ref); // stays at the original use site
        s.appendLeft(literal.end, ';'); // travels with the moved literal
        s.prepend(`const ${name}=`);
        return { code: s.toString(), map: s.generateMap({ hires: true, source: chunk.fileName }) };
      },
    },
  };
}
