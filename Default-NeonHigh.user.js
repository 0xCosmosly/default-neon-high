// ==UserScript==
// @name         Default-NeonHigh
// @namespace    http://tampermonkey.net/
// @version      3.2
// @description  Automatically switches Gemini to 4 Neon at High thinking level on launch, and respects manual changes.
// @author       0xCosmosly
// @license      MIT
// @homepageURL  https://github.com/0xCosmosly/default-neon-high
// @supportURL   https://github.com/0xCosmosly/default-neon-high/issues
// @match        https://gemini.google.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=google.com
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const DEBUG = false; // Flip to true to inspect step logs in DevTools Console
  const RETRY_MS = 400;
  const MAX_ATTEMPTS = 12;

  const HAS_NEON = /\bneon\b/i;
  const HAS_HIGH = /\bhigh\b/i;
  const PICKER_ATTR = /\b(open mode picker|switch model|mode picker|model picker)\b/i;
  const MODEL_TEXT = /\b(neon|pro|flash|thinking|fast|ultra)\b/i;
  const THINKING_LABEL = /^(thinking\s*level|thinking\s*effort|effort(\s*level)?|reasoning\s*effort)\b/i;
  const LEVEL_LABEL = /^(low|medium|high)\b/i;

  let inFlight = false;
  let autoDone = false;
  let manualOverride = false;
  let timer = null;
  let attempts = 0;

  const log = (...args) => DEBUG && console.log('[Default-NeonHigh]', ...args);
  const textOf = (el) => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isVisible(el) {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  async function waitFor(fn, timeout = 900, interval = 40) {
    const end = Date.now() + timeout;
    for (;;) {
      try {
        const v = fn();
        if (v) return v;
      } catch (_) { /* keep polling */ }
      if (Date.now() >= end) return null;
      await sleep(interval);
    }
  }

  // Dispatch a full pointer + mouse click sequence (without calling el.click() twice)
  function realClick(el) {
    if (!el) return;
    const target = clickTarget(el);
    const r = target.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      button: 0,
      buttons: 1,
    };
    target.focus?.({ preventScroll: true });
    if (typeof PointerEvent === 'function') {
      target.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    }
    target.dispatchEvent(new MouseEvent('mousedown', opts));
    if (typeof PointerEvent === 'function') {
      target.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    }
    target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
  }

  function hoverEl(el) {
    if (!el) return;
    const target = clickTarget(el);
    const r = target.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
    };
    if (typeof PointerEvent === 'function') {
      target.dispatchEvent(new PointerEvent('pointerenter', { ...opts, bubbles: false }));
      target.dispatchEvent(new PointerEvent('pointerover', opts));
    }
    target.dispatchEvent(new MouseEvent('mouseenter', { ...opts, bubbles: false }));
    target.dispatchEvent(new MouseEvent('mouseover', opts));
  }

  function clickTarget(el) {
    if (el.matches('button, [role="menuitem"], [role="menuitemradio"], [role="option"]')) return el;
    const inner = el.querySelector('button, [role="menuitem"], [role="menuitemradio"], [role="option"]');
    return inner && isVisible(inner) ? inner : el;
  }

  function visibleMenus() {
    return [...document.querySelectorAll('[role="menu"], [role="listbox"], .mat-mdc-menu-panel')]
      .filter((el) => isVisible(el) && getComputedStyle(el).pointerEvents !== 'none');
  }

  const menuOpen = () => visibleMenus().length > 0;

  function pickerButton() {
    const buttons = [...document.querySelectorAll('button')].filter(
      (b) => isVisible(b) && !b.closest('[role="menu"], [role="listbox"], .mat-mdc-menu-panel')
    );

    // Priority 1: aria-label ("Open mode picker..." or "Switch model...")
    let found = buttons.find((b) => PICKER_ATTR.test(b.getAttribute('aria-label') || ''));
    if (found) return found;

    // Priority 2: tooltip attributes ("Switch model (^⇧M)")
    found = buttons.find((b) =>
      PICKER_ATTR.test(
        [b.getAttribute('mattooltip'), b.getAttribute('data-tooltip'), b.getAttribute('title')]
          .filter(Boolean)
          .join(' ')
      )
    );
    if (found) return found;

    // Priority 3: menu-trigger button whose visible text names a Gemini mode
    return buttons.find((b) => {
      const hasMenuAttr = b.hasAttribute('aria-haspopup') || b.hasAttribute('aria-expanded');
      const txt = textOf(b);
      return hasMenuAttr && txt.length > 0 && txt.length < 40 && MODEL_TEXT.test(txt);
    });
  }

  // Combine aria-label + visible text so state detection works regardless of where Gemini places it
  function currentState() {
    const b = pickerButton();
    if (!b) return '';
    return `${b.getAttribute('aria-label') || ''} ${textOf(b)}`.replace(/\s+/g, ' ').trim();
  }

  const isNeon = () => HAS_NEON.test(currentState());
  const isHigh = () => HAS_HIGH.test(currentState());
  const isDone = () => isNeon() && isHigh();

  function menuItems() {
    const menus = visibleMenus();
    if (!menus.length) return [];

    // Prefer semantic menu rows first; fall back to plain buttons inside the menu
    const semantic = [];
    for (const m of menus) {
      semantic.push(...m.querySelectorAll('gem-menu-item, [role="menuitem"], [role="menuitemradio"], [role="option"]'));
    }
    const visibleSemantic = [...new Set(semantic)].filter(isVisible);
    if (visibleSemantic.length) return visibleSemantic;

    const buttons = [];
    for (const m of menus) {
      buttons.push(...m.querySelectorAll('button'));
    }
    return [...new Set(buttons)].filter(isVisible);
  }

  function neonItem() {
    const items = menuItems();
    return (
      items.find((el) => el.hasAttribute('data-mode-id') && HAS_NEON.test(textOf(el))) ||
      items.find((el) => {
        const txt = textOf(el);
        return HAS_NEON.test(txt) && !LEVEL_LABEL.test(txt) && !THINKING_LABEL.test(txt);
      })
    );
  }

  function thinkingItem() {
    return menuItems().find(
      (el) => !el.hasAttribute('data-mode-id') && THINKING_LABEL.test(textOf(el))
    );
  }

  function levelItems() {
    return menuItems().filter(
      (el) => !el.hasAttribute('data-mode-id') && LEVEL_LABEL.test(textOf(el))
    );
  }

  function highItem() {
    return levelItems().find((el) => /^high\b/i.test(textOf(el)));
  }

  async function openMenu() {
    if (menuOpen()) return true;
    const b = pickerButton();
    if (!isVisible(b)) return false;

    log('Opening picker menu via click on:', b);
    realClick(b);
    if (await waitFor(menuOpen, 450)) return true;

    // Fallback: trigger Gemini's Switch Model shortcut (Ctrl+Shift+M)
    log('Click did not open menu; trying Ctrl+Shift+M shortcut');
    const target = document.activeElement || document.body;
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'M',
        code: 'KeyM',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    return !!(await waitFor(menuOpen, 450));
  }

  async function ensureLevelRows() {
    if (levelItems().length) return true;
    const tl = thinkingItem();
    if (!tl) return false;

    // Hover first in case the effort picker is a hover-triggered submenu
    hoverEl(tl);
    if (await waitFor(() => levelItems().length, 180)) return true;

    // Otherwise click to expand
    realClick(tl);
    return !!(await waitFor(() => levelItems().length, 900));
  }

  async function apply() {
    if (manualOverride || autoDone || inFlight) return;
    if (!pickerButton()) return;

    if (isDone()) {
      log('Already Neon High:', currentState());
      autoDone = true;
      stop();
      return;
    }

    inFlight = true;
    try {
      log('Attempt', attempts + 1, '| state:', currentState());

      // Step 1 — select Neon
      if (!isNeon()) {
        if (await openMenu()) {
          const neon = await waitFor(neonItem, 900);
          if (neon) {
            realClick(neon);
            await waitFor(isNeon, 900);
            await sleep(150); // let any menu close animation start before Step 2
          }
        }
      }

      // Step 2 — select High thinking/effort level
      if (isNeon() && !isHigh()) {
        if (await openMenu()) {
          let hasLevels = await ensureLevelRows();
          // If the menu was mid-close after Step 1, wait for it to finish closing and reopen
          if (!hasLevels) {
            await waitFor(() => !menuOpen(), 500);
            if (await openMenu()) {
              hasLevels = await ensureLevelRows();
            }
          }
          if (hasLevels) {
            const hi = await waitFor(highItem, 900);
            if (hi) {
              realClick(hi);
              await waitFor(isDone, 900);
            }
          }
        }
      }

      if (isDone()) {
        log('Switched successfully:', currentState());
        autoDone = true;
        stop();
        return;
      }

      if (++attempts >= MAX_ATTEMPTS) {
        log('Giving up after max attempts. Last state:', currentState());
        closeMenu();
        autoDone = true;
        stop();
      }
    } finally {
      inFlight = false;
    }
  }

  function closeMenu() {
    if (!menuOpen()) return;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function schedule() {
    if (manualOverride || autoDone) {
      stop();
      return;
    }
    if (!timer) timer = setInterval(apply, RETRY_MS);
    apply();
  }

  function noteManualOverride(event) {
    if (!event.isTrusted) return;
    const t = event.target;
    if (!(t instanceof Element)) return;
    const item = t.closest('gem-menu-item, [role="menuitem"], [role="menuitemradio"], [role="option"]');
    if (!item || !isVisible(item)) return;
    const txt = textOf(item);
    const isMode = item.hasAttribute('data-mode-id') || (MODEL_TEXT.test(txt) && !THINKING_LABEL.test(txt));
    const isLevel = LEVEL_LABEL.test(txt);
    if (isMode || isLevel) {
      manualOverride = true;
      stop();
    }
  }

  function start() {
    document.addEventListener('pointerdown', noteManualOverride, true);
    document.addEventListener('click', noteManualOverride, true);

    const wrap = (fn) => function (...args) {
      const r = fn.apply(this, args);
      setTimeout(schedule, 0);
      return r;
    };
    history.pushState = wrap(history.pushState);
    history.replaceState = wrap(history.replaceState);
    window.addEventListener('popstate', schedule);
    window.addEventListener('focus', schedule);

    const obs = new MutationObserver(() => {
      if (!autoDone && !manualOverride) schedule();
    });
    obs.observe(document.body, { childList: true, subtree: true });

    schedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
