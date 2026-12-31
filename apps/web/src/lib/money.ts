/**
 * Format an exact decimal string with a currency symbol or ISO code.
 * Never converts monetary amounts through IEEE-754 floating-point numbers.
 */
export function formatMoney(amount: string, currency?: string): string {
  const trimmed = amount.trim();
  if (!trimmed) return '—';
  const cur = (currency ?? '').trim().toUpperCase();
  if (!cur) return trimmed;
  if (cur === 'INR') return `₹${trimmed}`;
  if (cur === 'USD') return `$${trimmed}`;
  if (cur === 'EUR') return `€${trimmed}`;
  if (cur === 'GBP') return `£${trimmed}`;
  return `${trimmed} ${cur}`;
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
