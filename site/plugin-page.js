import { swapBrokenIcon } from "./render.js";
import { importTrustedEd25519Keys, verifyDetachedEd25519 } from "./verify.js";

const STORAGE_THEME = "agy_web_theme_v1";
const SITE_BASE_URL = new URL("./", import.meta.url);

let toastTimer = null;

function showToast(message) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2200);
}

async function copyText(text, label = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    window.prompt("Copy value:", text);
  }
}

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  } else {
    delete document.documentElement.dataset.theme;
  }
}

async function verifyCatalogSignature() {
  const sigEl = document.getElementById("plugin-sig-status");
  if (!sigEl) return;

  if (!globalThis.crypto?.subtle) {
    sigEl.textContent = "Verification needs HTTPS";
    return;
  }

  try {
    const keyMap = await importTrustedEd25519Keys();
    if (keyMap.size === 0) {
      sigEl.textContent = "Signing key not configured";
      return;
    }

    const [indexRes, sigRes] = await Promise.all([
      fetch(new URL("index-v2.json", SITE_BASE_URL).href, { cache: "no-cache" }),
      fetch(new URL("index-v2.json.sig", SITE_BASE_URL).href, { cache: "reload" }),
    ]);
    if (!indexRes.ok || !sigRes.ok) {
      sigEl.textContent = "Signature check unavailable";
      return;
    }

    const [rawBuf, sigEnvelope] = await Promise.all([indexRes.arrayBuffer(), sigRes.json()]);
    const verified = await verifyDetachedEd25519({
      fileName: "index-v2.json",
      rawBuf,
      sigEnvelope,
      keyMap,
    });
    sigEl.textContent = `Verified Ed25519 (${verified.keyId.slice(0, 8)})`;
    sigEl.dataset.sigState = "verified";
  } catch (err) {
    sigEl.textContent = `Verification error: ${err?.message || "unknown"}`;
    sigEl.dataset.sigState = "invalid";
  }
}

function bootPluginPage() {
  applyTheme(localStorage.getItem(STORAGE_THEME) || "");

  const themeBtn = document.getElementById("btn-theme");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const current = document.documentElement.dataset.theme || (prefersDark ? "dark" : "light");
      const next = current === "dark" ? "light" : "dark";
      localStorage.setItem(STORAGE_THEME, next);
      applyTheme(next);
    });
  }

  document.addEventListener("error", swapBrokenIcon, true);

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-copy]");
    if (!btn) return;
    copyText(btn.dataset.copy, btn.dataset.copyLabel || "Copied to clipboard");
  });

  verifyCatalogSignature();
}

bootPluginPage();
