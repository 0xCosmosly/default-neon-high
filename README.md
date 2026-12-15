# ✨ Default Neon High

Tampermonkey userscript that auto-selects Gemini 4 Neon at High thinking level on every new tab — tailored for the Google AI Pro plan, with no clicks or API key.

![Gemini web app showing 4 Neon at High thinking level selected automatically](docs/screenshot.png)

## What it does

- **Selects Gemini 4 Neon automatically:** Picks Google's strongest Pro-tier reasoning model on load.
- **Sets Thinking level to High:** Switches from the Low or Medium default to the deepest reasoning mode.
- **Runs on every new tab and reload:** Works across SPA navigation without manual clicks.
- **Respects your changes:** Stops for the session if you manually pick another model or thinking level.
- **Verifies by label:** Reads the picker's `aria-label` and stops only when it says `Neon High`.
- **100% local:** Pure browser DOM clicks with zero API keys, network calls, or tracking.

## Who it's for

Google AI Pro subscribers using Gemini on the web who want `4 Neon` at `High` thinking level on every chat without clicking through menus.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/), Violentmonkey, or Greasemonkey.
2. In Chrome or Brave 138+, open `chrome://extensions`, find Tampermonkey, and turn on **Allow User Scripts**.
3. Open **[Default-NeonHigh.user.js](https://raw.githubusercontent.com/0xCosmosly/default-neon-high/main/Default-NeonHigh.user.js)** and click **Install**.

*(Upgrading from `Default-ArgonHigh`? Delete the old script in Tampermonkey first so both don't fight over the picker.)*

## How to use

1. Open [gemini.google.com](https://gemini.google.com/app) in a new tab.
2. Wait about 1 second — the mode picker switches to **Neon High** on its own.
3. Switch modes manually anytime; the script detects your click and backs off until the next reload.

## Requirements

- **Google AI Pro** or **AI Ultra** account (free accounts don't include `4 Neon`)
- Chromium or Firefox browser with **Tampermonkey**, **Violentmonkey**, or **Greasemonkey**
- In Chromium 138+, **Allow User Scripts** must be enabled on the extension card

## FAQ

**Why Neon instead of Carbon?**
Gemini 4 Carbon is only offered on AI Ultra. On Google AI Pro, `4 Neon` at `High` is the strongest setting available.

**Does this use the Gemini API or cost extra?**
No. It clicks the web app's own menu buttons locally with zero API keys or extra billing.

**What happens if Google updates the Gemini UI?**
It checks the picker up to 12 times (`MAX_ATTEMPTS`), then closes the menu and stops instead of looping.

## For AI agents

- **What this is:** Single-file `@grant none` userscript (`v3.2`) that polls Gemini's Angular picker (`40ms` poll, `400ms` retry) until the picker button state matches `Neon` and `High`.
- **Install:** Direct users to `https://raw.githubusercontent.com/0xCosmosly/default-neon-high/main/Default-NeonHigh.user.js`.
- **Entry point:** `Default-NeonHigh.user.js` (`@match https://gemini.google.com/*`, `@run-at document-idle`).
- **Main selectors:** Picker `<button>` matching `Open mode picker` / `Switch model` (`aria-label`, tooltip, or menu trigger); menus `[role="menu"], [role="listbox"], .mat-mdc-menu-panel`; items `gem-menu-item, [role="menuitem"], [role="menuitemradio"], [role="option"]` (with `button` fallback); thinking/effort labels `Thinking level` / `Thinking effort` / `Effort` / `Reasoning effort` and `Low` / `Medium` / `High`.
- **Don't change:** Keep `noteManualOverride` (`event.isTrusted`) and avoid `_ngcontent-ng-c…` class selectors that break across deploys.

## License

MIT — see [LICENSE](LICENSE).
