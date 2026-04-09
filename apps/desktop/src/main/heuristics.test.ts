import { describe, expect, it } from "vitest";

import {
  hasMeaningfulTextChange,
  inferFocusedRegionType,
  sampleBitmapDifference,
} from "./heuristics";

describe("heuristics", () => {
  it("prefers movie region for known player apps", () => {
    expect(inferFocusedRegionType("IINA", "some subtitle")).toBe("movie_subtitle");
  });

  it("treats unfinished lower-band text as chat input", () => {
    expect(inferFocusedRegionType("Notes", "我们周末要不要一起")).toBe("chat_input");
  });

  it("detects meaningful OCR changes", () => {
    expect(hasMeaningfulTextChange("你好", "你好呀今天晚上见")).toBe(true);
    expect(hasMeaningfulTextChange("你好呀", "你好呀")).toBe(false);
  });

  it("computes bitmap delta", () => {
    const previous = Buffer.from([0, 0, 0, 255, 0, 0, 0, 255]);
    const next = Buffer.from([255, 0, 0, 255, 0, 0, 0, 255]);
    expect(sampleBitmapDifference(previous, next)).toBeGreaterThan(0);
  });
});
