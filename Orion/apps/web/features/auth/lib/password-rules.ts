/**
 * The same rules the server applies to a new password
 * (shared/auth_rbac/password_policy.py), checked as you type. The server
 * still decides; this only explains early.
 */

export const MIN_LENGTH = 10;
export const PASSPHRASE_LENGTH = 16;
const MAX_BYTES = 72;

const COMMON = new Set(
  `password passw0rd passwort motdepasse contrasena qwerty qwertyuiop asdfgh
  asdfghjkl zxcvbn zxcvbnm azerty letmein welcome iloveyou admin administrator
  login master monkey dragon football baseball cricket sunshine princess
  shadow superman batman trustno abc abcdef abcdefg abcdefgh secret orion
  aakaario changeme default guest test tester user root toor india hello
  freedom whatever starwars pokemon computer internet samsung google`.split(/\s+/),
);
const SEQUENCES = ["0123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

const kinds = (p: string) => [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;

function mostlySequence(lower: string): boolean {
  let run = 0;
  for (const seq of SEQUENCES) {
    const rev = [...seq].reverse().join("");
    for (let size = lower.length; size > 4; size--) {
      let hit = false;
      for (let i = 0; i + size <= lower.length; i++) {
        const piece = lower.slice(i, i + size);
        if (seq.includes(piece) || rev.includes(piece)) hit = true;
      }
      if (hit) {
        run = Math.max(run, size);
        break;
      }
    }
  }
  return run * 2 >= lower.length;
}

function personalParts(email: string, name: string): string[] {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  const parts = [...local.split(/[^a-z0-9]+/), local, ...name.toLowerCase().split(/\s+/)];
  return [...new Set(parts.map((p) => p.trim()))].filter((p) => p.length >= 4);
}

/** The first rule the password breaks, or null when it passes. */
export function passwordProblem(password: string, who: { email?: string; name?: string } = {}): string | null {
  if (password.length < MIN_LENGTH) return `Use at least ${MIN_LENGTH} characters.`;
  if (new TextEncoder().encode(password).length > MAX_BYTES) return `Use at most ${MAX_BYTES} bytes (about ${MAX_BYTES} letters).`;
  if (password !== password.trim()) return "Don't start or end the password with a space.";
  const lower = password.toLowerCase();
  if (new Set(lower).size < 4 || mostlySequence(lower))
    return "That password is too easy to guess. Avoid repeats and runs like 12345 or abcde.";
  const letters = lower.replace(/[^a-z]/g, "");
  if (COMMON.has(letters) || COMMON.has(letters.replace(/s+$/, "")))
    return "That's one of the most common passwords. Choose something less predictable.";
  if (personalParts(who.email ?? "", who.name ?? "").some((p) => lower.includes(p)))
    return "Don't use your name or email in your password.";
  if (password.length < PASSPHRASE_LENGTH && kinds(password) < 3)
    return `Mix at least three of: lowercase, uppercase, numbers, symbols. Or use a longer passphrase (${PASSPHRASE_LENGTH}+ characters).`;
  return null;
}

/** 0 (empty) to 4 (strong), for the meter. Anything that breaks a rule is at most 1. */
export function passwordScore(password: string, who: { email?: string; name?: string } = {}): number {
  if (!password) return 0;
  if (passwordProblem(password, who)) return 1;
  let score = 2;
  if (password.length >= 14 || kinds(password) === 4) score++;
  if (password.length >= 18 && kinds(password) >= 3) score++;
  return Math.min(score, 4);
}
