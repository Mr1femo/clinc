import { isDuplicateMatch, normalizePhone, namesMatch } from "./duplicate.util";

const base = {
  id: "1",
  mrn: "MRN-2026-0001",
  fullNameAr: "أحمد محمد",
  fullNameEn: "Ahmed Mohammed",
  dateOfBirth: new Date("1988-03-12"),
  phone: "0501234567",
  email: "ahmed@example.com",
  status: "ACTIVE",
};

describe("duplicate detection", () => {
  it("matches on phone", () => {
    expect(
      isDuplicateMatch(
        {
          fullNameAr: "آخر",
          fullNameEn: "Other",
          dateOfBirth: "1990-01-01",
          phone: "050-123-4567",
        },
        base,
      ),
    ).toBe(true);
  });

  it("matches on name + date of birth", () => {
    expect(
      isDuplicateMatch(
        {
          fullNameAr: "أحمد محمد",
          fullNameEn: "Ahmed Mohammed",
          dateOfBirth: "1988-03-12",
          phone: "0500000000",
        },
        base,
      ),
    ).toBe(true);
  });

  it("matches on email", () => {
    expect(
      isDuplicateMatch(
        {
          fullNameAr: "س",
          fullNameEn: "X",
          dateOfBirth: "2000-01-01",
          phone: "0500000000",
          email: "AHMED@example.com",
        },
        base,
      ),
    ).toBe(true);
  });

  it("does not auto-merge different people", () => {
    expect(
      isDuplicateMatch(
        {
          fullNameAr: "نورة",
          fullNameEn: "Noura",
          dateOfBirth: "1995-11-02",
          phone: "0559876543",
        },
        base,
      ),
    ).toBe(false);
  });

  it("normalizes phone and names", () => {
    expect(normalizePhone("050-123 4567")).toBe("0501234567");
    expect(namesMatch("Ahmed  Mohammed", "ahmed mohammed")).toBe(true);
  });
});
