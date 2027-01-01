// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/analytics/next", async () => {
  const React = await import("react");
  return {
    Analytics: vi.fn(() =>
      React.createElement("div", { "data-analytics-boundary": "visible" }),
    ),
  };
});

import { Analytics } from "@vercel/analytics/next";
import RootLayout from "@/app/layout";

const ANALYTICS_MARKER = "[data-analytics-boundary]";

function renderLayout(): Document {
  const markup = renderToStaticMarkup(
    <RootLayout params={Promise.resolve({})}>
      <main id="page-children">
        <p>Page content</p>
      </main>
    </RootLayout>,
  );
  return new DOMParser().parseFromString(markup, "text/html");
}

describe("root layout analytics contract", () => {
  beforeEach(() => {
    vi.mocked(Analytics).mockClear();
  });

  it("renders page children normally", () => {
    const document = renderLayout();
    const children = document.getElementById("page-children");

    expect(children).not.toBeNull();
    expect(children?.textContent).toContain("Page content");
  });

  it("mounts the named Analytics component from @vercel/analytics/next exactly once inside <body> after the children", () => {
    const document = renderLayout();
    const body = document.body;
    const children = document.getElementById("page-children");
    const markers = document.querySelectorAll(ANALYTICS_MARKER);

    expect(vi.mocked(Analytics)).toHaveBeenCalledTimes(1);
    expect(children).not.toBeNull();
    expect(markers).toHaveLength(1);

    const marker = markers[0];
    if (!children || !marker) {
      throw new Error("Expected page children and an analytics marker");
    }
    expect(body.contains(marker)).toBe(true);
    expect(children.contains(marker)).toBe(false);
    const relation = children.compareDocumentPosition(marker);
    expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});
