import { formatSequence } from "./sequence-format";

describe("formatSequence", () => {
  it("builds an organization-scoped MRN", () => {
    expect(formatSequence("MRN", 2026, 1)).toBe("MRN-2026-0001");
    expect(formatSequence("MRN", 2026, 12)).toBe("MRN-2026-0012");
  });
});
