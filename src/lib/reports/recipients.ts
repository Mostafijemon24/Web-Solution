const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 10;
const MAX_EMAIL_LEN = 254;

export function normalizeRecipients(raw: unknown, fallback?: string) {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\n]+/) : [];
  const cleaned = list
    .map((v) => String(v || "").trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(cleaned)];
  if (unique.length > MAX_RECIPIENTS) {
    const err = new Error(`At most ${MAX_RECIPIENTS} recipients are allowed`);
    err.name = "VALIDATION";
    throw err;
  }
  const tooLong = unique.find((e) => e.length > MAX_EMAIL_LEN);
  if (tooLong) {
    const err = new Error("Recipient email is too long");
    err.name = "VALIDATION";
    throw err;
  }
  const invalid = unique.filter((e) => !EMAIL_RE.test(e));
  if (invalid.length) {
    const err = new Error(`Invalid recipient: ${invalid[0]}`);
    err.name = "VALIDATION";
    throw err;
  }
  const out = unique;
  if (!out.length && fallback && EMAIL_RE.test(fallback.toLowerCase()) && fallback.length <= MAX_EMAIL_LEN) {
    out.push(fallback.toLowerCase());
  }
  if (!out.length) {
    const err = new Error("At least one recipient email is required");
    err.name = "VALIDATION";
    throw err;
  }
  return out;
}
