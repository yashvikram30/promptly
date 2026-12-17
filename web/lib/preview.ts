import type { Files } from "./api";

/**
 * Turns the project's files into ONE self-contained HTML string for an iframe.
 * We inline style.css and script.js ourselves because a sandboxed iframe has no
 * cookies, so it could not fetch them from the server.
 */
export function buildSrcDoc(files: Files): string | null {
  const html = files["index.html"];
  if (html === undefined) return null;

  const doc = new DOMParser().parseFromString(html, "text/html");

  doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
    const css = files[(link.getAttribute("href") ?? "").replace(/^\.?\//, "")];
    if (css === undefined) return; // external stylesheet (e.g. fonts): leave it alone
    const style = doc.createElement("style");
    style.textContent = css;
    link.replaceWith(style);
  });

  doc.querySelectorAll<HTMLScriptElement>("script[src]").forEach((script) => {
    const js = files[(script.getAttribute("src") ?? "").replace(/^\.?\//, "")];
    if (js === undefined) return;
    script.remove();
    const inline = doc.createElement("script");
    // Run after the page exists, like a script placed at the end of <body>.
    inline.textContent = js.replace(/<\/script/gi, "<\\/script");
    doc.body.appendChild(inline);
  });

  // A srcdoc page has no address of its own, so "#menu" resolves against OUR page and
  // the iframe would load the whole studio. Handle in-page links ourselves, and keep
  // relative links and forms from navigating the frame at all.
  const guard = doc.createElement("script");
  guard.textContent = `(${GUARD.toString()})();`;
  doc.body.appendChild(guard);

  return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
}

/** Runs INSIDE the preview iframe (it is stringified into the page). */
function GUARD() {
  document.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a");
      const href = a?.getAttribute("href");
      if (!a || href === null || href === undefined) return;
      if (/^(https?:|mailto:|tel:)/i.test(href)) return; // real external links work
      e.preventDefault();
      if (href.startsWith("#")) {
        const id = decodeURIComponent(href.slice(1));
        const el = id ? document.getElementById(id) : null;
        if (el) el.scrollIntoView({ behavior: "smooth" });
        else if (!id) window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    true,
  );
  document.addEventListener(
    "submit",
    (e) => {
      const action = (e.target as HTMLFormElement).getAttribute("action") ?? "";
      if (!/^https?:/i.test(action)) e.preventDefault();
    },
    true,
  );
}
