type SearchableCustomer = { id: string; full_name: string; phone: string | null };

function customerMatchRank(customer: SearchableCustomer, term: string) {
  const name = customer.full_name.trim().toLowerCase();
  const phone = customer.phone?.trim().toLowerCase() ?? "";
  if (name === term || phone === term) return 4;
  if (name.startsWith(term) || phone.startsWith(term)) return 3;
  if (!name.includes(term) && !phone.includes(term)) return 0;

  const normalizedName = name.replace(/[^\p{L}\p{N}]+/gu, " ");
  const normalizedTerm = term.replace(/[^\p{L}\p{N}]+/gu, " ");
  return (" " + normalizedName).includes(" " + normalizedTerm) ? 2 : 1;
}

export function rankCustomerMatches<T extends SearchableCustomer>(customers: readonly T[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return customers;

  return customers.map(customer => ({ customer, rank: customerMatchRank(customer, term) }))
    .filter(match => match.rank > 0)
    .sort((a, b) => b.rank - a.rank
      || a.customer.full_name.trim().length - b.customer.full_name.trim().length
      || a.customer.full_name.localeCompare(b.customer.full_name)
      || a.customer.id.localeCompare(b.customer.id))
    .map(match => match.customer);
}
