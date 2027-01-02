import { afterEach, describe, expect, it, vi } from 'vitest';
import html from '../index.html?raw';

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  }
  vi.resetModules();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function bootAppWithStorage(descriptor) {
  vi.resetModules();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.stubGlobal('matchMedia', () => ({ matches: true, addListener() {}, removeListener() {} }));
  vi.stubGlobal('scrollTo', vi.fn());
  window.location.hash = '#/';
  await import('../src/main.js');
  await new Promise(resolve => setTimeout(resolve, 20));
}

describe('application initialization with restricted browser storage', () => {
  it('starts cleanly with an in-memory fallback and warning when localStorage getter throws SecurityError', async () => {
    await bootAppWithStorage({
      get() {
        throw Object.assign(new Error('Storage blocked by privacy settings'), { name: 'SecurityError' });
      },
    });

    const banner = document.querySelector('#err');
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toMatch(/cannot be saved/i);

    // User can still navigate, load demo tasks, check in, and toggle tasks during this session.
    document.querySelector('[data-a="demo"]').click();
    document.querySelector('[data-a="energy"][data-v="low"]').click();
    window.dispatchEvent(new Event('hashchange'));

    const checkboxes = document.querySelectorAll('#main input[data-a="tog"]');
    expect(checkboxes).toHaveLength(2);
    checkboxes[0].checked = true;
    checkboxes[0].dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.querySelector('[aria-label="Tasks done"]').getAttribute('aria-valuenow')).toBe('1');
  });

  it('starts cleanly with warning when localStorage.getItem throws SecurityError', async () => {
    await bootAppWithStorage({
      value: {
        getItem() {
          throw Object.assign(new Error('Blocked'), { name: 'SecurityError' });
        },
        setItem() {
          throw Object.assign(new Error('Blocked'), { name: 'SecurityError' });
        },
      },
    });

    const banner = document.querySelector('#err');
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toMatch(/storage is unavailable/i);
    expect(document.querySelector('#main h1').textContent).toMatch(/energy/i);
  });
});
