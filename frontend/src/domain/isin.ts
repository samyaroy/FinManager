/**
 * ISO 6166 ISIN validation.
 *
 * Twelve characters: two-letter country code, nine alphanumeric NSIN, one check
 * digit computed by the Luhn algorithm over the digit-expanded string
 * (A→10, B→11 … Z→35). The README calls this out as one of three things with a
 * plausible-looking wrong answer, so it gets its own tests.
 */

const ISIN_SHAPE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

export function isValidIsin(candidate: string): boolean {
  const isin = candidate.trim().toUpperCase();
  if (!ISIN_SHAPE.test(isin)) return false;
  return checkDigit(isin.slice(0, 11)) === Number(isin[11]);
}

/** The check digit for an 11-character ISIN body. */
export function checkDigit(body: string): number {
  const digits = body
    .toUpperCase()
    .split("")
    .map((char) => {
      const code = char.charCodeAt(0);
      // A–Z expand to their two-digit ordinal (A = 10), 0–9 stay as they are.
      return code >= 65 && code <= 90 ? String(code - 55) : char;
    })
    .join("");

  // Luhn, doubling from the rightmost digit leftwards.
  let sum = 0;
  let double = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return (10 - (sum % 10)) % 10;
}

/** The country the ISIN was issued in — "IN", "US", "AE" and so on. */
export function isinCountry(isin: string): string | null {
  const trimmed = isin.trim().toUpperCase();
  return ISIN_SHAPE.test(trimmed) ? trimmed.slice(0, 2) : null;
}

export function formatIsin(isin: string): string {
  return isin.trim().toUpperCase();
}
