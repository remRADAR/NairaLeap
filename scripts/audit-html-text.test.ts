import { describe, expect, test } from "bun:test";

import { decodeHtmlEntities, sanitizeArticleHtml } from "../src/lib/html-text";

describe("decodeHtmlEntities", () => {
  test("decodes named, decimal and hex entities", () => {
    expect(decodeHtmlEntities("Tom &amp; Jerry &#8217;said&#x27;")).toBe("Tom & Jerry ’said'");
  });

  test("decodes entities without a trailing semicolon", () => {
    expect(decodeHtmlEntities("&amp and &#65")).toBe("& and A");
  });

  test("leaves unknown or invalid entities untouched", () => {
    expect(decodeHtmlEntities("&bogus; &#x110000; &#-1;")).toBe("&bogus; &#x110000; &#-1;");
  });

  test("decodes exactly once", () => {
    expect(decodeHtmlEntities("&amp;lt;")).toBe("&lt;");
  });

  test("returns empty input unchanged", () => {
    expect(decodeHtmlEntities("")).toBe("");
  });
});

describe("sanitizeArticleHtml", () => {
  test("removes scripts and styles with their contents", () => {
    expect(sanitizeArticleHtml('<p>Keep</p><script>alert("x")</script><style>p{}</style>')).toBe(
      "<p>Keep</p>",
    );
  });

  test("drops event handler attributes but keeps safe content", () => {
    expect(sanitizeArticleHtml('<p onclick="alert(1)" class="lead">Hi</p>')).toBe(
      '<p class="lead">Hi</p>',
    );
    expect(sanitizeArticleHtml('<img src="https://x/y.png" onerror="alert(1)">')).toBe(
      '<img src="https://x/y.png" />',
    );
  });

  test("rejects javascript: and entity-obfuscated URLs", () => {
    expect(sanitizeArticleHtml('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeArticleHtml('<a href="javas&#99;ript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeArticleHtml('<img src="data:image/svg+xml;base64,PHN2Zz4=">')).toBe(
      "<img />",
    );
  });

  test("keeps safe and protocol-relative URLs", () => {
    expect(sanitizeArticleHtml('<a href="https://naira.leap/a?b=1">x</a>')).toBe(
      '<a href="https://naira.leap/a?b=1">x</a>',
    );
    expect(sanitizeArticleHtml('<a href="//cdn.example/x">x</a>')).toBe(
      '<a href="//cdn.example/x">x</a>',
    );
  });

  test("handles '>' inside quoted attributes without truncating the tag", () => {
    expect(
      sanitizeArticleHtml('<img src="https://x/y.png" alt="a > b"><p>after</p>'),
    ).toBe('<img src="https://x/y.png" alt="a > b" /><p>after</p>');
  });

  test("removes comments, including those containing markup", () => {
    expect(sanitizeArticleHtml("<!-- <script>alert(1)</script> --><p>ok</p>")).toBe("<p>ok</p>");
  });

  test("keeps only the first of duplicate attributes", () => {
    expect(sanitizeArticleHtml('<a href="https://a.example" href="https://b.example">x</a>')).toBe(
      '<a href="https://a.example">x</a>',
    );
    expect(sanitizeArticleHtml('<a href="https://a.example" href="javascript:alert(1)">x</a>')).toBe(
      '<a href="https://a.example">x</a>',
    );
  });

  test("forces a safe rel on new-tab links", () => {
    expect(sanitizeArticleHtml('<a href="https://x" target="_blank" rel="opener">x</a>')).toBe(
      '<a href="https://x" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  test("strips unknown tags but keeps their text", () => {
    expect(
      sanitizeArticleHtml("<figure><figcaption>cap</figcaption></figure><blink>text</blink>"),
    ).toBe("<figure><figcaption>cap</figcaption></figure>text");
  });

  test("returns empty input unchanged", () => {
    expect(sanitizeArticleHtml("")).toBe("");
  });
});
