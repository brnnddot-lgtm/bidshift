import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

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
  if (
    clean.startsWith("fe80:") ||
    clean.startsWith("fc") ||
    clean.startsWith("fd") ||
    clean.startsWith("ff")
  ) {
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

export async function resolveAndAssertSafePublicAddresses(
  hostname: string,
  lookupImpl: DnsLookupFn = defaultDnsLookup
): Promise<Array<{ address: string; family: 4 | 6 }>> {
  const clean = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const literalFamily = net.isIP(clean);
  if (literalFamily === 4 || literalFamily === 6) {
    if (isPrivateOrReservedIp(clean)) {
      throw new ExternalUrlValidationError(
        `Blocked private or reserved IP address: ${clean}`
      );
    }
    return [{ address: clean, family: literalFamily }];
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

  const verified: Array<{ address: string; family: 4 | 6 }> = [];
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new ExternalUrlValidationError(
        `Blocked DNS rebinding / private target IP (${record.address}) for host '${clean}'.`
      );
    }
    const fam =
      record.family === 6 || net.isIPv6(record.address) ? 6 : 4;
    verified.push({ address: record.address, family: fam });
  }
  return verified;
}

export async function assertSafeResolvedPublicAddress(
  hostname: string,
  lookupImpl: DnsLookupFn = defaultDnsLookup
): Promise<void> {
  await resolveAndAssertSafePublicAddresses(hostname, lookupImpl);
}

export class ExternalUrlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExternalUrlValidationError";
  }
}

export class ResponseSizeLimitError extends Error {
  readonly statusCode = 413;
  constructor(message: string) {
    super(message);
    this.name = "ResponseSizeLimitError";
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

export interface PinnedHttpsFetchResult {
  status: number;
  headers: Headers;
  remoteAddress: string;
  body: Uint8Array;
}

/**
 * Executes a single-hop HTTPS GET request whose TCP socket is pinned strictly
 * to DNS-verified public IPs (preventing TOCTOU DNS rebinding) AND inspects the
 * live socket's `remoteAddress` upon connect before reading any response bytes.
 */
export async function pinnedHttpsGetSingleHop(
  url: URL,
  options: {
    dnsLookup?: DnsLookupFn;
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    allowedHosts?: readonly string[];
  } = {}
): Promise<PinnedHttpsFetchResult> {
  const safeParsed = assertSafeExternalFetchUrl(
    url.toString(),
    options.allowedHosts
  );
  const resolved = await resolveAndAssertSafePublicAddresses(
    safeParsed.hostname,
    options.dnsLookup
  );
  const chosen = resolved[0]!;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;

  return new Promise<PinnedHttpsFetchResult>((resolve, reject) => {
    let settled = false;
    let wallClockTimer: ReturnType<typeof setTimeout> | null = null;
    const clearWallTimer = () => {
      if (wallClockTimer !== null) {
        clearTimeout(wallClockTimer);
        wallClockTimer = null;
      }
    };
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      clearWallTimer();
      reject(err);
    };
    const finishOk = (value: PinnedHttpsFetchResult) => {
      if (settled) return;
      settled = true;
      clearWallTimer();
      resolve(value);
    };

    const req = https.request(
      {
        agent: false,
        protocol: "https:",
        hostname: safeParsed.hostname,
        port: safeParsed.port ? Number(safeParsed.port) : 443,
        path: `${safeParsed.pathname}${safeParsed.search}`,
        method: "GET",
        servername: safeParsed.hostname.replace(/^\[|\]$/g, ""),
        headers: {
          "Accept-Encoding": "gzip, deflate, br",
          ...(options.headers ?? {}),
        },
        lookup: (
          _hostname: string,
          lookupOpts: { all?: boolean },
          cb: (
            err: NodeJS.ErrnoException | null,
            address: string | Array<{ address: string; family: number }>,
            family?: number
          ) => void
        ) => {
          if (lookupOpts && lookupOpts.all) {
            cb(null, [{ address: chosen.address, family: chosen.family }]);
          } else {
            cb(null, chosen.address, chosen.family);
          }
        },
        timeout: timeoutMs,
      },
      (res) => {
        const socketRemote = res.socket?.remoteAddress;
        if (!socketRemote || isPrivateOrReservedIp(socketRemote)) {
          res.destroy();
          finishErr(
            new ExternalUrlValidationError(
              `Blocked actual socket connection to non-public remote address (${socketRemote ?? "unknown"}).`
            )
          );
          return;
        }

        const respHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) {
            for (const item of v) respHeaders.append(k, item);
          } else if (typeof v === "string") {
            respHeaders.set(k, v);
          }
        }

        const encoding = (res.headers["content-encoding"] ?? "")
          .toString()
          .toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (encoding.includes("gzip")) {
          const gunzip = zlib.createGunzip();
          res.on("error", (e) => gunzip.destroy(e));
          stream = res.pipe(gunzip);
        } else if (encoding.includes("deflate")) {
          const inflate = zlib.createInflate();
          res.on("error", (e) => inflate.destroy(e));
          stream = res.pipe(inflate);
        } else if (encoding.includes("br")) {
          const brotli = zlib.createBrotliDecompress();
          res.on("error", (e) => brotli.destroy(e));
          stream = res.pipe(brotli);
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        stream.on("data", (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes > maxBytes) {
            res.destroy();
            if ("destroy" in stream && typeof stream.destroy === "function") {
              stream.destroy();
            }
            finishErr(
              new ResponseSizeLimitError(
                `Document exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`
              )
            );
            return;
          }
          chunks.push(chunk);
        });

        stream.on("end", () => {
          const combined = Buffer.concat(chunks, totalBytes);
          finishOk({
            status: res.statusCode ?? 500,
            headers: respHeaders,
            remoteAddress: socketRemote,
            body: new Uint8Array(
              combined.buffer,
              combined.byteOffset,
              combined.byteLength
            ),
          });
        });

        stream.on("error", (err: Error) => {
          finishErr(err);
        });
      }
    );

    req.on("socket", (socket) => {
      const verifyRemote = () => {
        const addr = socket.remoteAddress;
        if (addr && isPrivateOrReservedIp(addr)) {
          req.destroy(
            new ExternalUrlValidationError(
              `Blocked actual socket connection to private/reserved destination IP (${addr}).`
            )
          );
        }
      };
      if (socket.remoteAddress) {
        verifyRemote();
      } else {
        socket.once("connect", verifyRemote);
      }
    });

    req.on("timeout", () => {
      req.destroy(
        new Error(`Request to ${safeParsed.hostname} timed out after ${timeoutMs}ms.`)
      );
    });

    req.on("error", (err: Error) => {
      finishErr(err);
    });

    wallClockTimer = setTimeout(() => {
      const err = new Error(
        `Request to ${safeParsed.hostname} timed out after ${timeoutMs}ms.`
      );
      finishErr(err);
      req.destroy(err);
    }, timeoutMs);
    if (typeof wallClockTimer.unref === "function") {
      wallClockTimer.unref();
    }

    req.end();
  });
}
