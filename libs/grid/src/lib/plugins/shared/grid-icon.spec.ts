import { describe, expect, it } from 'vitest';
import { gridIconHTML } from './grid-icon';

describe('gridIconHTML (#938)', () => {
  it('defaults to an empty kebab-case data-icon host for the plugin CSS to bind', () => {
    expect(gridIconHTML(undefined, 'close')).toBe('<span data-icon="close"></span>');
    expect(gridIconHTML({}, 'pinLeft')).toBe('<span data-icon="pin-left"></span>');
    expect(gridIconHTML({ pin: '' }, 'pin')).toBe('<span data-icon="pin"></span>');
  });

  it('returns a gridConfig.icons override, serializing an HTMLElement', () => {
    expect(gridIconHTML({ close: '<b>x</b>' }, 'close')).toBe('<b>x</b>');
    const el = document.createElement('i');
    el.className = 'my-pin';
    expect(gridIconHTML({ pin: el }, 'pin')).toBe('<i class="my-pin"></i>');
  });
});
