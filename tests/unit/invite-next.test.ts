import { describe, expect, it } from "vitest";
import { invitationNext } from "../../src/features/auth/invite-next";

describe("invitation redirect target", () => {
  const token = "a".repeat(64);

  it("preserves a valid single-use invitation path", () => {
    expect(invitationNext(`/invite?token=${token}`)).toBe(`/invite?token=${token}`);
  });


  it.each([
    "https://attacker.example",
    "//attacker.example",
    "/admin",
    `/invite?token=${"A".repeat(64)}`,
    `/invite?token=${"a".repeat(63)}`,
    `/invite?token=${token}&next=https://attacker.example`,
    null,
    undefined,
    42,
  ])("falls back safely for an unrecognized target: %s", (value) => {
    expect(invitationNext(value)).toBe("/workspace");
  });
});
