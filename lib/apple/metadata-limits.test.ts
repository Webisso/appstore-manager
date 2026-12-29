import { describe, expect, it } from "vitest";
import { fitKeywords } from "./metadata-limits";

describe("fitKeywords", () => {
  it("drops whole trailing keywords until the list fits", () => {
    expect(fitKeywords("puzzle, cargo, forklift", 12)).toBe("puzzle,cargo");
  });

  it("keeps a list that fits once spaces are removed", () => {
    expect(fitKeywords("one, two, three", 13)).toBe("one,two,three");
  });

  it("does not cut a single keyword in half", () => {
    expect(fitKeywords("forklift", 4)).toBe("forklift");
  });
});
