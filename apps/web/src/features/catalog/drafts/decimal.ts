/**
 * Exact plain-decimal and raw-JSON helpers for clinical draft editing.
 * Never converts decimal values through IEEE-754 floating-point arithmetic.
 */

const PLAIN_DECIMAL_REGEX = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function isPlainDecimal(value: string): boolean {
  return PLAIN_DECIMAL_REGEX.test(value.trim());
}

function splitDecimalParts(raw: string): { negative: boolean; intPart: string; fracPart: string } {
  const trimmed = raw.trim();
  if (!PLAIN_DECIMAL_REGEX.test(trimmed)) {
    throw new Error('Value must be a plain decimal string without exponent notation.');
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const dot = unsigned.indexOf('.');
  const intPart = dot === -1 ? unsigned : unsigned.slice(0, dot);
  const fracPart = dot === -1 ? '' : unsigned.slice(dot + 1);
  return { negative, intPart, fracPart };
}

/**
 * Exact order comparison between two plain decimal strings using BigInt scaling.
 * Returns -1 when a < b, 0 when numerically equal (ignoring trailing zeros / -0), 1 when a > b.
 */
export function comparePlainDecimals(a: string, b: string): -1 | 0 | 1 {
  const pa = splitDecimalParts(a);
  const pb = splitDecimalParts(b);
  const scale = Math.max(pa.fracPart.length, pb.fracPart.length);
  const digitsA = pa.intPart + pa.fracPart.padEnd(scale, '0');
  const digitsB = pb.intPart + pb.fracPart.padEnd(scale, '0');
  const magA = BigInt(digitsA);
  const magB = BigInt(digitsB);
  const valA = pa.negative && magA !== 0n ? -magA : magA;
  const valB = pb.negative && magB !== 0n ? -magB : magB;
  if (valA < valB) return -1;
  if (valA > valB) return 1;
  return 0;
}

export function estimateUtf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function readJsonStringEnd(raw: string, start: number): number {
  let i = start + 1;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      return i + 1;
    }
    i += 1;
  }
  return raw.length;
}

function readJsonNumberEnd(raw: string, start: number): number {
  let i = start;
  if (raw[i] === '-') i += 1;
  while (i < raw.length && raw[i] >= '0' && raw[i] <= '9') i += 1;
  if (raw[i] === '.') {
    i += 1;
    while (i < raw.length && raw[i] >= '0' && raw[i] <= '9') i += 1;
  }
  if (raw[i] === 'e' || raw[i] === 'E') {
    i += 1;
    if (raw[i] === '+' || raw[i] === '-') i += 1;
    while (i < raw.length && raw[i] >= '0' && raw[i] <= '9') i += 1;
  }
  return i;
}

/**
 * Parses JSON while converting unquoted numeric literals for specified object keys
 * into exact strings before JSON.parse touches them, preserving trailing zeros and
 * arbitrary decimal precision. Never modifies content inside string literals.
 */
export function parseJsonPreservingDecimalFields(raw: string, keys: ReadonlySet<string>): unknown {
  if (!raw) return {};
  let out = '';
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch !== '"') {
      out += ch;
      i += 1;
      continue;
    }

    const strEnd = readJsonStringEnd(raw, i);
    const token = raw.slice(i, strEnd);
    out += token;
    i = strEnd;

    let j = i;
    while (j < raw.length && isWhitespace(raw[j])) j += 1;
    if (raw[j] !== ':') {
      continue;
    }

    let decodedKey = '';
    try {
      decodedKey = JSON.parse(token) as string;
    } catch {
      continue;
    }
    if (!keys.has(decodedKey)) {
      continue;
    }

    // Preserve whitespace and colon verbatim.
    let k = j + 1;
    while (k < raw.length && isWhitespace(raw[k])) k += 1;
    out += raw.slice(i, k);
    i = k;

    const firstValChar = raw[i];
    if (firstValChar === '-' || (firstValChar >= '0' && firstValChar <= '9')) {
      const numEnd = readJsonNumberEnd(raw, i);
      out += `"${raw.slice(i, numEnd)}"`;
      i = numEnd;
    }
  }

  return JSON.parse(out) as unknown;
}
