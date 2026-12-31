const DECIMAL_RE = /^-?\d+(?:\.\d+)?$/;

function parseScaled(value: string): { scaled: bigint; scale: number } | null {
  const trimmed = value.trim();
  if (!DECIMAL_RE.test(trimmed)) return null;
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const digits = BigInt((intPart || '0') + fracPart);
  return { scaled: negative ? -digits : digits, scale: fracPart.length };
}

function formatScaled(scaled: bigint, scale: number): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const str = abs.toString().padStart(scale + 1, '0');
  const out = scale === 0 ? str : `${str.slice(0, -scale)}.${str.slice(-scale)}`;
  return negative && abs !== 0n ? `-${out}` : out;
}

/**
 * Exact BigInt addition of decimal strings for display-only running totals.
 * Returns null if any value is not a valid decimal string.
 * Never uses IEEE-754 floating-point arithmetic.
 */
export function sumDecimals(values: ReadonlyArray<string>): string | null {
  const parsed: Array<{ scaled: bigint; scale: number }> = [];
  let maxScale = 0;
  for (const raw of values) {
    if (!raw.trim()) continue;
    const p = parseScaled(raw);
    if (!p) return null;
    parsed.push(p);
    if (p.scale > maxScale) maxScale = p.scale;
  }
  if (parsed.length === 0) return '0';
  let total = 0n;
  for (const p of parsed) {
    total += p.scaled * 10n ** BigInt(maxScale - p.scale);
  }
  return formatScaled(total, maxScale);
}

/**
 * Exact BigInt subtraction (a - b) for display-only remaining balance.
 */
export function subtractDecimals(a: string, b: string): string | null {
  const pa = parseScaled(a);
  const pb = parseScaled(b);
  if (!pa || !pb) return null;
  const maxScale = Math.max(pa.scale, pb.scale);
  const diff =
    pa.scaled * 10n ** BigInt(maxScale - pa.scale) -
    pb.scaled * 10n ** BigInt(maxScale - pb.scale);
  return formatScaled(diff, maxScale);
}
