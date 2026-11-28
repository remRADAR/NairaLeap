// Utilities for safely rendering editorial text and HTML at the render boundary.
//
// WordPress editorial content is stored with HTML entities (&amp;, &#8217;, …) and may
// contain markup that should never reach the DOM unfiltered. These helpers decode
// entities for plain-text fields and sanitize article HTML through an allowlist.

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  deg: "°",
  times: "×",
  divide: "÷",
  middot: "·",
  bull: "•",
  prime: "′",
  Prime: "″",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
};

export function decodeHtmlEntities(value: string): string {
  if (!value) return value;
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);?/g, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const hex = entity.startsWith("#x") || entity.startsWith("#X");
      const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    const decoded = NAMED_ENTITIES[entity];
    return decoded !== undefined ? decoded : match;
  });
}

export function cleanText(value: string): string {
  return decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
}

// Allowlist sanitizer for article HTML. Only a small set of safe, semantic tags and
// attributes are retained; everything else (scripts, iframes, handlers, …) is
// stripped. Text content of removed elements is preserved where reasonable.
const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "strike",
  "del",
  "ins",
  "sub",
  "sup",
  "a",
  "ul",
  "ol",
  "li",
  "blockquote",
  "q",
  "cite",
  "code",
  "pre",
  "span",
  "div",
  "figure",
  "figcaption",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title", "target", "rel"]),
  img: new Set(["src", "alt", "title", "width", "height", "loading", "decoding"]),
  "*": new Set(["class", "id", "lang", "dir"]),
};

const VOID_TAGS = new Set(["br", "hr", "img"]);

const isSafeUrl = (value: string): boolean => {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.startsWith("#") || trimmed.startsWith("/") || trimmed.startsWith("?")) return true;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("tel:")
  ) {
    return true;
  }
  // Block javascript:, data:, vbscript:, etc.
  return false;
};

// We sanitize by walking the HTML with a tiny state machine that recognizes tags.
// This is not a full HTML parser, but it is sufficient for the editorial content we
// store and avoids pulling in a dependency.
export function sanitizeArticleHtml(html: string): string {
  if (!html) return html;

  // Remove script/style/iframe/object/embed/noscript blocks entirely (incl. contents).
  let out = html.replace(
    /<(script|style|iframe|object|embed|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    "",
  );
  // Remove any remaining dangerous void tags.
  out = out.replace(/<(script|style|iframe|object|embed|noscript|template)\b[^>]*\/?>/gi, "");

  // Process tags: keep allowlisted, drop others but keep their inner text.
  let result = "";
  let i = 0;
  const len = out.length;
  while (i < len) {
    const lt = out.indexOf("<", i);
    if (lt === -1) {
      result += out.slice(i);
      break;
    }
    result += out.slice(i, lt);
    // Find matching '>'
    const gt = out.indexOf(">", lt);
    if (gt === -1) {
      result += out.slice(lt);
      break;
    }
    const tagContent = out.slice(lt + 1, gt);
    i = gt + 1;

    // Comment
    if (tagContent.startsWith("!--")) {
      // skip comment
      continue;
    }
    // Doctype / processing instruction
    if (tagContent.startsWith("!") || tagContent.startsWith("?")) {
      continue;
    }

    const isClosing = tagContent.startsWith("/");
    const body = isClosing ? tagContent.slice(1).trim() : tagContent.trim();
    // Tag name
    const nameMatch = body.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (!nameMatch) {
      // Not a valid tag; treat literally.
      result += "<" + tagContent + ">";
      continue;
    }
    const tagName = nameMatch[1].toLowerCase();

    if (isClosing) {
      if (ALLOWED_TAGS.has(tagName)) {
        result += `</${tagName}>`;
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(tagName)) {
      // Drop tag but keep inner text (already appended as text between tags).
      continue;
    }

    // Parse attributes
    const attrsStr = body.slice(nameMatch[0].length).trim();
    const attrs: string[] = [];
    // Simple attribute parser
    const attrRegex = /([a-zA-Z_:][a-zA-Z0-9_:\-.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let m: RegExpExecArray | null;
    const allowedForTag = ALLOWED_ATTRS[tagName] ?? new Set();
    const globalAllowed = ALLOWED_ATTRS["*"];
    while ((m = attrRegex.exec(attrsStr)) !== null) {
      const attrName = m[1].toLowerCase();
      const attrValue =
        m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : "";
      const hasValue = m[0].includes("=");
      if (!allowedForTag.has(attrName) && !globalAllowed.has(attrName)) continue;
      // URL safety
      if (attrName === "href" || attrName === "src") {
        if (!isSafeUrl(attrValue)) continue;
      }
      // Event handlers (on*) already excluded by allowlist.
      if (attrName.startsWith("on")) continue;
      if (hasValue) {
        attrs.push(`${attrName}="${attrValue.replace(/"/g, "&quot;")}"`);
      } else {
        attrs.push(attrName);
      }
    }

    // Force safe rel/target for links
    if (tagName === "a") {
      // ensure rel for target blank
      const hasTargetBlank = attrs.some((a) => a === 'target="_blank"' || a === "target='_blank'");
      if (hasTargetBlank && !attrs.some((a) => a.startsWith("rel="))) {
        attrs.push('rel="noopener noreferrer"');
      }
    }

    const attrString = attrs.length ? " " + attrs.join(" ") : "";
    if (VOID_TAGS.has(tagName)) {
      result += `<${tagName}${attrString} />`;
    } else {
      result += `<${tagName}${attrString}>`;
    }
  }

  return result;
}
