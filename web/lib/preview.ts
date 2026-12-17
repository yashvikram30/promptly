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

  return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
}
