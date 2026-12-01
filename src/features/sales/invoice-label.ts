export function formatInvoiceNumber(number: string | number | bigint) {
  return "INV-" + String(number).padStart(6, "0");
}
