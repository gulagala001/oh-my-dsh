// Decimal limits are whole tokens or milliseconds. Scaling 1.001 as a
// binary float can lose a unit or round a non-integer into an integer.
export function scaledValue(raw, scale = 1, integer = true) {
  const match = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match) return NaN;
  if (!integer) {
    const value = Number(raw) * scale;
    return Number.isFinite(value) ? value : NaN;
  }
  if (!Number.isSafeInteger(scale) || scale <= 0) return NaN;
  const [whole, fraction = ''] = match[2].split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return 0;
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  const exponent = Number(match[3] || 0) - fraction.length + (digits.length - end);
  // A safe integer contains at most 16 digits. With trailing zeroes removed,
  // at least one of 2 and 5 must come entirely from the integer scale, which
  // can supply at most 52 powers of either. This also bounds BigInt work.
  if (end + exponent > 16 || exponent < -52) return NaN;
  let units = BigInt(digits.slice(0, end)) * BigInt(scale);
  if (exponent >= 0) units *= 10n ** BigInt(exponent);
  else {
    const divisor = 10n ** BigInt(-exponent);
    if (units % divisor) return NaN;
    units /= divisor;
  }
  const value = Number(match[1] === '-' ? -units : units);
  return Number.isSafeInteger(value) ? value : NaN;
}
