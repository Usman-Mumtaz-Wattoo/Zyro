import { expect, it } from "vitest";
import { rankCustomerMatches } from "../../src/features/customers/customer-search";

it("ranks exact, leading, word-start, and partial customer names", () => {
  const customers = ["HasanAli", "Zain Ali", "Ali Raza", "Ali"].map((full_name, index) => ({ full_name, id: String(index), phone: null }));
  expect(rankCustomerMatches(customers, " ALI ").map(customer => customer.full_name)).toEqual(["Ali", "Ali Raza", "Zain Ali", "HasanAli"]);
});

it("keeps full phone matches ahead of partial phone matches", () => {
  const ali = { id: "1", full_name: "Ali", phone: "0301" };
  const zain = { id: "2", full_name: "Zain", phone: "03011234567" };
  expect(rankCustomerMatches([zain, ali], "0301")).toEqual([ali, zain]);
});
