import { APPOINTMENT_TRANSITIONS, ENCOUNTER_TRANSITIONS, canTransition } from "@mcos/shared";

describe("appointment and encounter status machines", () => {
  it("allows the primary appointment path and rejects illegal ones", () => {
    expect(canTransition(APPOINTMENT_TRANSITIONS, "BOOKED", "ARRIVED")).toBe(true);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "ARRIVED", "IN_CONSULTATION")).toBe(true);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "IN_CONSULTATION", "COMPLETED")).toBe(true);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "BOOKED", "CANCELLED")).toBe(true);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "BOOKED", "NO_SHOW")).toBe(true);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "CANCELLED", "ARRIVED")).toBe(false);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "NO_SHOW", "IN_CONSULTATION")).toBe(false);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "COMPLETED", "ARRIVED")).toBe(false);
    expect(canTransition(APPOINTMENT_TRANSITIONS, "COMPLETED", "CANCELLED")).toBe(false);
  });

  it("allows encounter close/cancel only from IN_PROGRESS", () => {
    expect(canTransition(ENCOUNTER_TRANSITIONS, "IN_PROGRESS", "CLOSED")).toBe(true);
    expect(canTransition(ENCOUNTER_TRANSITIONS, "IN_PROGRESS", "CANCELLED")).toBe(true);
    expect(canTransition(ENCOUNTER_TRANSITIONS, "CLOSED", "IN_PROGRESS")).toBe(false);
    expect(canTransition(ENCOUNTER_TRANSITIONS, "CANCELLED", "CLOSED")).toBe(false);
  });
});
