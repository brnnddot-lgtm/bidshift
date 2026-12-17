import dns from "node:dns/promises";
import net from "node:net";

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
  if (a >= 224) return true; // Multicast & reserved 240.0.0.0/4
  return false;
}

function isPrivateOrReservedIpv6(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!clean.includes(":")) return false;
  if (clean === "::1" || clean === "::") return true;
  if (clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("ff")) {
    return true;
  }
  // Check IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (clean.startsWith("::ffff:")) {
    const v4Part = clean.slice("::ffff:".length);
    if (v4Part.includes(".")) {
      return isPrivateOrReservedIpv4(v4Part);
    }
    const hexGroups = v4Part.split(":");
    if (hexGroups.length === 2) {
      const hi = parseInt(hexGroups[0], 16);
      const lo = parseInt(hexGroups[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const mapped = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(mapped);
      }
    }
  }
  return false;
}

export function isPrivateOrReservedIp(ipOrHost: string): boolean {
  const clean = ipOrHost.replace(/^\[|\]$/g, "").trim().toLowerCase();
  if (!clean) return true;
  if (isPrivateOrReservedIpv4(clean) || isPrivateOrReservedIpv6(clean)) {
    return true;
  }
  return false;
}

function isObfuscatedNumericIpHostname(hostname: string): boolean {
  // Reject integer-encoded (e.g. 2130706433), hex (0x7f000001), or octal dotted hostnames
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    return true;
  }
  const parts = hostname.split(".");
  if (
    parts.length >= 2 &&
    parts.length <= 4 &&
    parts.every((p) => /^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(p)) &&
    parts.some((p) => /^0x/i.test(p) || (p.length > 1 && p.startsWith("0")))
  ) {
    return true;
  }
  return false;
}

export type DnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname: string) =>
  dns.lookup(hostname, { all: true, verbatim: true });

export async function assertSafeResolvedPublicAddress(
  hostname: string,
  lookupImpl: DnsLookupFn = defaultDnsLookup
): Promise<void> {
  const clean = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (net.isIP(clean)) {
    if (isPrivateOrReservedIp(clean)) {
      throw new ExternalUrlValidationError(
        `Blocked private or reserved IP address: ${clean}`
      );
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupImpl(clean);
  } catch {
    throw new ExternalUrlValidationError(
      `Could not verify public DNS resolution for host '${clean}'.`
    );
  }

  if (!records || records.length === 0) {
    throw new ExternalUrlValidationError(
      `Host '${clean}' resolved to zero IP addresses.`
    );
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new ExternalUrlValidationError(
        `Blocked DNS rebinding / private target IP (${record.address}) for host '${clean}'.`
      );
    }
  }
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
  if (
    !hostname ||
    BLOCKED_HOSTS.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localhost") ||
    isObfuscatedNumericIpHostname(hostname)
  ) {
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
