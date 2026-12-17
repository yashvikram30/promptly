"""Finds real problems in a generated site, with no AI and no browser.

check_site() takes {path: content} (the shape db.get_all_files returns) and gives back
a list of plain-English problems. An empty list means nothing was found.
"""
from html.parser import HTMLParser
from urllib.parse import urlparse

MAX_PROBLEMS = 12      # keep the list short enough to hand to the builder


def _local_path(ref: str) -> str | None:
    """The file a link points at, or None if it is not a local file (web address, #anchor, mailto...)."""
    ref = ref.strip()
    if not ref or ref.startswith(("#", "//", "data:", "javascript:")):
        return None
    parsed = urlparse(ref)
    if parsed.scheme or parsed.netloc:
        return None
    path = parsed.path
    while path.startswith("./"):
        path = path[2:]
    return path.lstrip("/") or None


class _Page(HTMLParser):
    """Collects what the checks need while the HTML is read once."""

    def __init__(self):
        super().__init__()
        self.refs: list[tuple[str, str]] = []     # (what links it, local path)
        self.anchors: list[str] = []              # #targets that links point at
        self.ids: set[str] = set()
        self.images_without_alt = 0
        self.has_viewport = False

    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if "id" in a:
            self.ids.add(a["id"])
        if tag == "a" and "name" in a:
            self.ids.add(a["name"])
        if tag == "link" and a.get("href") and "stylesheet" in a.get("rel", "").lower():
            self._ref("stylesheet", a["href"])
        elif tag == "script" and a.get("src"):
            self._ref("script", a["src"])
        elif tag == "img":
            if a.get("src"):
                self._ref("image", a["src"])
            if "alt" not in a:
                self.images_without_alt += 1
        elif tag == "a" and a.get("href"):
            href = a["href"].strip()
            if href.startswith("#") and len(href) > 1:
                self.anchors.append(href[1:])
            else:
                path = _local_path(href)
                if path and path.lower().endswith(".html"):
                    self._ref("link", href)
        elif tag == "meta" and a.get("name", "").lower() == "viewport":
            self.has_viewport = True

    handle_startendtag = handle_starttag      # <img ... /> counts the same

    def _ref(self, kind: str, ref: str):
        path = _local_path(ref)
        if path:
            self.refs.append((kind, path))


def check_site(files: dict[str, str]) -> list[str]:
    problems: list[str] = []
    if "index.html" not in files:
        return ["There is no index.html. The site needs one as its home page."]

    for name in sorted(p for p in files if p.lower().endswith(".html")):
        page = _Page()
        try:
            page.feed(files[name])
            page.close()
        except Exception:
            problems.append(f"{name} could not be read as HTML. Rewrite it with valid markup.")
            continue

        seen = set()
        for kind, path in page.refs:
            if path not in files and (kind, path) not in seen:
                seen.add((kind, path))
                problems.append(f"{name} uses the {kind} “{path}”, but that file does not exist. Create it or fix the path.")
        for target in dict.fromkeys(page.anchors):
            if target not in page.ids:
                problems.append(f"{name} has a link to #{target}, but nothing on the page has id=\"{target}\".")
        if page.images_without_alt:
            n = page.images_without_alt
            problems.append(f"{name} has {n} image{'s' if n > 1 else ''} with no alt text. Add a short alt to each.")
        if not page.has_viewport:
            problems.append(f"{name} has no <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">, so it will look wrong on phones.")

    return problems[:MAX_PROBLEMS]
