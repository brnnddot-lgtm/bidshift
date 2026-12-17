const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function isPrivateOrReservedIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = nums;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrReservedIpv6(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!clean.includes(":")) return false;
  if (clean === "::1" || clean === "::") return true;
  if (clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
    return true;
  }
  return false;
}

export class ExternalUrlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExternalUrlValidationError";
  }
}

export function validateExternalHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || BLOCKED_HOSTS.has(hostname) || hostname.endsWith(".local")) {
    return null;
  }

  if (isPrivateOrReservedIpv4(hostname) || isPrivateOrReservedIpv6(hostname)) {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  return parsed.toString();
}

export function assertSafeExternalFetchUrl(
  rawUrl: string,
  allowedHosts?: readonly string[]
): URL {
  const valid = validateExternalHttpUrl(rawUrl);
  if (!valid) {
    throw new ExternalUrlValidationError(
      `Blocked unsafe or non-public URL: ${rawUrl}`
    );
  }

  const parsed = new URL(valid);
  if (parsed.protocol !== "https:") {
    throw new ExternalUrlValidationError(
      `External procurement API requests require HTTPS: ${parsed.hostname}`
    );
  }

  if (allowedHosts && allowedHosts.length > 0) {
    const host = parsed.hostname.toLowerCase();
    const match = allowedHosts.some((allowed) => host === allowed.toLowerCase());
    if (!match) {
      throw new ExternalUrlValidationError(
        `Host '${host}' is not on the allowlist for this adapter.`
      );
    }
  }

  return parsed;
}
