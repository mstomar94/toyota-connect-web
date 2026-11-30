import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataView } from "./DataView";

describe("shared returned-data rendering", () => {
  it("omits authentication-like fields at every level and escapes returned text", () => {
    const html = renderToStaticMarkup(
      <DataView
        value={{
          accessToken: "TOP_SECRET",
          nested: {
            AUTHID: "NESTED_SECRET",
            label: "<script>unsafe()</script>",
          },
          password: "PASSWORD_SECRET",
        }}
      />,
    );
    for (const value of [
      "TOP_SECRET",
      "NESTED_SECRET",
      "PASSWORD_SECRET",
      "<script>",
    ])
      expect(html).not.toContain(value);
    expect(html).toContain("&lt;script&gt;unsafe()&lt;/script&gt;");
  });
  it("bounds nested arrays and depth while preserving explicit missing values", () => {
    const html = renderToStaticMarkup(
      <DataView
        value={{
          rows: Array.from({ length: 101 }, (_, index) => `ROW_${index}_VALUE`),
          deep: { one: { two: { three: { hidden: "TOO_DEEP" } } } },
          absent: null,
        }}
      />,
    );
    expect(html).toContain("ROW_99_VALUE");
    expect(html).not.toContain("ROW_100_VALUE");
    expect(html).not.toContain("TOO_DEEP");
    expect(html).toContain("Additional nested data returned");
    expect(html).toContain("Not provided");
  });
});
