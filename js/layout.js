/* Layout: Full / Compact player and show-hide of sections (View menu in the top bar).
 *
 * Each layout keeps its own list of visible sections in localStorage ("layoutPrefs").
 * The <head> script applies the same classes before first paint, so there is no flash:
 *   html.lay-compact            compact mini-player layout
 *   html.hide-<part>            sidebar (playlists) | radio | tracks | deck | viz is hidden
 * Lyrics use the app's own toggle (#btnToggleLyrics / .workspace.lyrics-collapsed).
 *
 * In the desktop app (window.soundarisDesktop from electron/preload.js) Full opens the window
 * maximized and Compact turns it into a small mini-player window sized to its content.
 * Installed as a web app (Chrome / Edge on a computer), Compact resizes the app window the same way.
 * In Chrome / Edge the Now Playing card can also float on top of other windows ("Pop-out player",
 * Document Picture-in-Picture).
 */
(function (global) {
  "use strict";

  const KEY = "layoutPrefs";
  const CLASS_PARTS = ["sidebar", "radio", "tracks", "deck", "viz"];
  const DEFAULTS = {
    full: { sidebar: true, radio: true, tracks: true, deck: true, viz: true, lyrics: true },
    compact: { sidebar: false, radio: false, tracks: false, deck: false, viz: true, lyrics: false },
  };

  const desktop = global.soundarisDesktop || null;
  const root = document.documentElement;
  let prefs = loadPrefs();
  let switching = false;
  let fitTimer = null;

  function loadPrefs() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) || "null");
    } catch (e) {
      saved = null;
    }
    saved = saved && typeof saved === "object" ? saved : {};
    return {
      mode: saved.mode === "compact" ? "compact" : "full",
      onTop: Boolean(saved.onTop),
      fullWindow: saved.fullWindow || null,
      full: Object.assign({}, DEFAULTS.full, saved.full),
      compact: Object.assign({}, DEFAULTS.compact, saved.compact),
    };
  }

  function savePrefs() {
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch (e) {
      // Storage full or blocked: layout still works for this session.
    }
  }

  const current = () => prefs[prefs.mode];
  const $ = (id) => document.getElementById(id);

  // ---- Lyrics go through the app (js/app.js exposes soundarisLyrics) so its state and saving stay in charge ----
  function lyricsShown() {
    if (global.soundarisLyrics) return global.soundarisLyrics.isVisible();
    const ws = $("workspace");
    return Boolean(ws) && !ws.classList.contains("lyrics-collapsed");
  }

  function setLyrics(show) {
    if (global.soundarisLyrics) global.soundarisLyrics.setVisible(show);
  }

  // ---- Mobile tab view: compact uses its own value so the phone tab rules don't apply ----
  function syncMobileView() {
    const body = document.body;
    if (prefs.mode === "compact") {
      if (body.getAttribute("data-mobile-view") !== "compact") body.setAttribute("data-mobile-view", "compact");
    } else if (body.getAttribute("data-mobile-view") === "compact") {
      const playerTab = document.querySelector('#mobileNavBar [data-mobile-view="player"]');
      if (playerTab) playerTab.click();
      else body.setAttribute("data-mobile-view", "player");
    }
  }

  function applyClasses() {
    root.classList.toggle("lay-compact", prefs.mode === "compact");
    const p = current();
    CLASS_PARTS.forEach((part) => root.classList.toggle("hide-" + part, !p[part]));
    syncMobileView();
  }

  function syncMenu() {
    const p = current();
    document.querySelectorAll("#viewMenu .view-seg-btn").forEach((btn) => {
      const on = btn.dataset.layout === prefs.mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-checked", String(on));
    });
    const name = $("viewModeName");
    if (name) name.textContent = prefs.mode === "compact" ? "Compact" : "Full";
    document.querySelectorAll("#viewMenu input[data-part]").forEach((input) => {
      const part = input.dataset.part;
      input.checked = part === "lyrics" ? lyricsShown() : Boolean(p[part]);
    });
    const onTop = $("chkKeepOnTop");
    if (onTop) onTop.checked = prefs.onTop;
  }

  // ---- Desktop window sizing ----
  // Height the compact player needs: lay the page out at its natural height, read it, restore.
  function measureCompactHeight() {
    const shell = document.querySelector(".app-shell");
    if (!shell) return 0;
    root.classList.add("lay-measure");
    const h = shell.getBoundingClientRect().height;
    root.classList.remove("lay-measure");
    return Math.ceil(h);
  }

  function nextFrames() {
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  // After the window changes size, wait until the page has actually re-laid out at the new width.
  function waitForWidth(width) {
    return new Promise((resolve) => {
      const start = performance.now();
      (function check() {
        if (!width || Math.abs(global.innerWidth - width) <= 2 || performance.now() - start > 600) resolve();
        else requestAnimationFrame(check);
      })();
    });
  }

  async function fitCompactWindow() {
    if (prefs.mode !== "compact") return;
    if (desktop) {
      await nextFrames();
      const h = measureCompactHeight();
      if (h > 0) await desktop.fitHeight(h);
    } else if (canResizeWebWindow()) {
      await fitWebWindow();
    }
  }

  function scheduleFit() {
    if (!(desktop || canResizeWebWindow()) || prefs.mode !== "compact" || switching) return;
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitCompactWindow, 60);
  }

  // ---- Installed web app on a computer: Compact resizes the app's own window ----
  const COMPACT_WIDTH = 480;
  // Outer width we last set. With display scaling the width reads back a pixel off; reusing our own
  // value stops the window creeping wider on every refit.
  let compactOuterWidth = 0;

  function canResizeWebWindow() {
    return (
      !desktop &&
      typeof global.matchMedia === "function" &&
      global.matchMedia("(display-mode: standalone)").matches &&
      global.matchMedia("(pointer: fine)").matches
    );
  }

  function windowFrame() {
    return { w: global.outerWidth - global.innerWidth, h: global.outerHeight - global.innerHeight };
  }

  const availLeft = () => (Number.isFinite(screen.availLeft) ? screen.availLeft : 0);
  const availTop = () => (Number.isFinite(screen.availTop) ? screen.availTop : 0);

  async function fitWebWindow() {
    await nextFrames();
    const h = measureCompactHeight();
    if (h <= 0) return;
    const height = Math.min(screen.availHeight, h + windowFrame().h);
    const width =
      compactOuterWidth && Math.abs(global.outerWidth - compactOuterWidth) <= 3 ? compactOuterWidth : global.outerWidth;
    compactOuterWidth = width;
    global.resizeTo(width, height);
    const bottom = availTop() + screen.availHeight;
    if (global.screenY + height > bottom) global.moveTo(global.screenX, bottom - height);
  }

  async function resizeWebWindow(mode) {
    if (!canResizeWebWindow()) return;
    if (mode === "compact") {
      prefs.fullWindow = { w: global.outerWidth, h: global.outerHeight, x: global.screenX, y: global.screenY };
      savePrefs();
      const width = COMPACT_WIDTH + windowFrame().w;
      compactOuterWidth = width;
      global.resizeTo(width, Math.min(screen.availHeight, 600));
      global.moveTo(availLeft() + screen.availWidth - width - 24, availTop() + 24);
      await waitForWidth(COMPACT_WIDTH);
      await fitWebWindow();
      // Settle in the bottom-right corner, like a mini-player.
      global.moveTo(
        availLeft() + screen.availWidth - global.outerWidth - 24,
        availTop() + screen.availHeight - global.outerHeight - 24
      );
    } else {
      const f = prefs.fullWindow;
      if (f && f.w > COMPACT_WIDTH + 100) {
        global.resizeTo(f.w, f.h);
        global.moveTo(f.x, f.y);
      } else {
        global.moveTo(availLeft(), availTop());
        global.resizeTo(screen.availWidth, screen.availHeight);
      }
    }
  }

  // ---- Actions ----
  async function setMode(mode) {
    if (mode !== "full" && mode !== "compact") return;
    if (mode === prefs.mode && !switching) return;
    switching = true;
    // Remember the lyrics choice of the layout we are leaving, then switch.
    prefs[prefs.mode].lyrics = lyricsShown();
    prefs.mode = mode;
    savePrefs();
    applyClasses();
    setLyrics(Boolean(current().lyrics));
    syncMenu();
    try {
      if (desktop) {
        const res = await desktop.setLayout(mode);
        if (mode === "compact") {
          await waitForWidth(res && res.width);
          switching = false;
          await fitCompactWindow();
        }
      } else {
        await resizeWebWindow(mode);
      }
    } catch (e) {
      // Window sizing is a nicety; the page layout has already switched.
    } finally {
      switching = false;
    }
  }

  function setPart(part, visible) {
    if (part === "lyrics") {
      setLyrics(visible);
      // The workspace observer records the change and refits the window.
      return;
    }
    current()[part] = visible;
    savePrefs();
    applyClasses();
    syncMenu();
    scheduleFit();
  }

  // ---- Pop-out player: the Now Playing card floats above other windows (Chrome / Edge) ----
  let pip = null;

  const pipSupported = () => !desktop && "documentPictureInPicture" in global;

  // The pop-out uses the Compact layout's choices for the deck and visualizer.
  function pipRootClasses() {
    const c = prefs.compact;
    return ["lay-compact", "is-pip"].concat(c.deck ? [] : ["hide-deck"], c.viz ? [] : ["hide-viz"]).join(" ");
  }

  function mirrorRoot(doc) {
    const r = doc.documentElement;
    ["data-theme", "data-light-theme", "lang"].forEach((attr) => {
      const v = root.getAttribute(attr);
      if (v === null) r.removeAttribute(attr);
      else r.setAttribute(attr, v);
    });
    r.className = pipRootClasses();
  }

  function syncPipButton() {
    const btn = $("btnPopOutPlayer");
    if (!btn) return;
    const label = btn.querySelector("span");
    if (label) label.textContent = pip ? "Bring player back" : "Pop-out player";
    btn.setAttribute("aria-pressed", String(Boolean(pip)));
  }

  async function togglePip() {
    if (pip) {
      pip.win.close();
      return;
    }
    const card = $("nowPlayingCard");
    if (!card || !pipSupported()) return;
    let win;
    try {
      win = await global.documentPictureInPicture.requestWindow({
        width: 440,
        height: prefs.compact.deck ? 700 : 460,
      });
    } catch (e) {
      return;
    }
    const doc = win.document;
    doc.title = "SoundAris";
    // Same stylesheets as the page (absolute URLs, so fonts and images resolve).
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
      if (node.tagName === "LINK") {
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.href = node.href;
        doc.head.appendChild(link);
      } else {
        doc.head.appendChild(node.cloneNode(true));
      }
    });
    mirrorRoot(doc);
    doc.body.className = "pip-body";

    const placeholder = document.createElement("section");
    placeholder.className = "panel pip-placeholder";
    placeholder.setAttribute("aria-label", "Now Playing");
    placeholder.innerHTML =
      '<p>The player is in its pop-out window.</p><button type="button" class="btn btn-secondary btn-sm">Bring it back</button>';
    placeholder.querySelector("button").addEventListener("click", () => win.close());

    card.before(placeholder);
    global.soundarisPipDocument = doc;
    doc.body.appendChild(card);
    global.dispatchEvent(new Event("soundaris:card-moved"));

    // Theme changes in the main window follow into the pop-out.
    const observer = new MutationObserver(() => mirrorRoot(doc));
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-light-theme", "class"] });

    // Keyboard shortcuts (Space, arrows, N, P, M ...) work while the pop-out has focus.
    doc.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "c" || e.key === "C") return;
      if (e.code === "Space" || e.key.startsWith("Arrow")) e.preventDefault();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, code: e.code, bubbles: true }));
    });

    win.addEventListener("pagehide", () => {
      observer.disconnect();
      placeholder.replaceWith(card);
      global.soundarisPipDocument = null;
      pip = null;
      global.dispatchEvent(new Event("soundaris:card-moved"));
      syncPipButton();
    });

    pip = { win };
    syncPipButton();
  }

  function bindMenu() {
    const menu = $("viewMenu");
    if (!menu) return;

    const pipBtn = $("btnPopOutPlayer");
    if (pipBtn) {
      pipBtn.addEventListener("click", () => {
        menu.open = false;
        togglePip();
      });
    }

    menu.querySelectorAll(".view-seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.layout));
    });
    menu.querySelector(".view-seg").addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const next = prefs.mode === "full" ? "compact" : "full";
      setMode(next).then(() => {
        const btn = menu.querySelector('.view-seg-btn[data-layout="' + next + '"]');
        if (btn) btn.focus();
      });
    });
    menu.querySelectorAll("input[data-part]").forEach((input) => {
      input.addEventListener("change", () => setPart(input.dataset.part, input.checked));
    });

    const onTop = $("chkKeepOnTop");
    if (onTop) {
      onTop.addEventListener("change", () => {
        prefs.onTop = onTop.checked;
        savePrefs();
        if (desktop) desktop.setOnTop(prefs.onTop).catch(() => {});
      });
    }

    // Stay open while ticking boxes; close on an outside click or Escape.
    document.addEventListener("click", (e) => {
      if (menu.open && !menu.contains(e.target)) menu.open = false;
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menu.open) {
        menu.open = false;
        const trigger = menu.querySelector("summary");
        if (trigger) trigger.focus();
      }
    });
    menu.addEventListener("toggle", () => {
      if (menu.open) syncMenu();
    });
  }

  function bindShortcut() {
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setMode(prefs.mode === "compact" ? "full" : "compact");
      }
    });
  }

  function watchApp() {
    // Lyrics toggled anywhere (L key, Lyrics button, Find Lyrics): remember it for this layout.
    const ws = $("workspace");
    if (ws) {
      new MutationObserver(() => {
        if (switching) return;
        const shown = lyricsShown();
        if (current().lyrics !== shown) {
          current().lyrics = shown;
          savePrefs();
        }
        syncMenu();
        scheduleFit();
      }).observe(ws, { attributes: true, attributeFilter: ["class"] });
    }
    // The app switches phone tabs in a few places; keep the compact view in charge.
    new MutationObserver(() => {
      if (prefs.mode === "compact") syncMobileView();
    }).observe(document.body, { attributes: true, attributeFilter: ["data-mobile-view"] });
  }

  async function init() {
    if (desktop) {
      document.querySelectorAll(".view-desktop-only").forEach((el) => el.classList.remove("hidden"));
    }
    if (pipSupported()) {
      document.querySelectorAll(".view-pip-only").forEach((el) => el.classList.remove("hidden"));
    }

    // "Compact player" shortcut of the installed app opens index.html?layout=compact.
    let requestedMode = null;
    try {
      const params = new URLSearchParams(global.location.search);
      const wanted = params.get("layout");
      if (wanted === "compact" || wanted === "full") {
        requestedMode = wanted;
        params.delete("layout");
        const query = params.toString();
        global.history.replaceState(null, "", global.location.pathname + (query ? "?" + query : "") + global.location.hash);
      }
    } catch (e) {
      requestedMode = null;
    }
    bindMenu();
    bindShortcut();
    applyClasses();
    // The app restores the lyrics panel from its own saved state; make it match this layout.
    setLyrics(Boolean(current().lyrics));
    syncMenu();
    watchApp();

    if (desktop) {
      try {
        const win = await desktop.getLayout();
        if (prefs.onTop !== Boolean(win && win.onTop)) await desktop.setOnTop(prefs.onTop);
        if (!win || win.mode !== prefs.mode) {
          switching = true;
          await setMode(prefs.mode);
        }
      } catch (e) {
        // Ignore: the page layout is already correct.
      }
    }
    if (requestedMode && requestedMode !== prefs.mode) await setMode(requestedMode);
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
