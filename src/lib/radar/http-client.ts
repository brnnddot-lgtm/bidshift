import {
  assertSafeExternalFetchUrl,
  pinnedHttpsGetSingleHop,
} from "./url-safety";

export interface RateLimitedClientOptions {
  minIntervalMs?: number;
  maxRetries?: number;
  timeoutMs?: number;
  allowedHosts?: readonly string[];
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class RateLimitedHttpClient {
  private lastRequestAt = 0;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly allowedHosts?: readonly string[];
  private readonly fetchImpl?: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(options: RateLimitedClientOptions = {}) {
    this.minIntervalMs = Math.max(0, options.minIntervalMs ?? 350);
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? 15000);
    this.allowedHosts = options.allowedHosts;
    this.fetchImpl = options.fetchImpl;
    this.sleepImpl = options.sleepImpl ?? defaultSleep;
  }

  async getJson<T = unknown>(
    url: string,
    init: RequestInit = {}
  ): Promise<T> {
    const safeUrl = assertSafeExternalFetchUrl(url, this.allowedHosts);

    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const waitMs = Math.max(0, this.lastRequestAt + this.minIntervalMs - Date.now());
      if (waitMs > 0) {
        await this.sleepImpl(waitMs);
      }
      this.lastRequestAt = Date.now();

      try {
        const reqHeaders: Record<string, string> = {
          Accept: "application/json",
          "User-Agent": "BidSift-Radar/1.0 (+https://bidsift.app)",
        };
        if (init.headers && typeof init.headers === "object") {
          for (const [k, v] of Object.entries(init.headers)) {
            if (typeof v === "string") reqHeaders[k] = v;
          }
        }

        let status: number;
        let headers: Headers;
        let jsonBody: T | null = null;

        if (this.fetchImpl) {
          const res = await this.fetchImpl(safeUrl.toString(), {
            ...init,
            headers: reqHeaders,
            signal: AbortSignal.timeout(this.timeoutMs),
          });
          status = res.status;
          headers = res.headers;
          if (res.ok) {
            jsonBody = (await res.json()) as T;
          }
        } else {
          const res = await pinnedHttpsGetSingleHop(safeUrl, {
            headers: reqHeaders,
            timeoutMs: this.timeoutMs,
            maxBytes: 15 * 1024 * 1024,
            allowedHosts: this.allowedHosts,
          });
          status = res.status;
          headers = res.headers;
          if (status >= 200 && status < 300) {
            jsonBody = JSON.parse(new TextDecoder("utf-8").decode(res.body)) as T;
          }
        }

        if (status === 429 || status >= 500) {
          const retryAfter = Number(headers.get("retry-after") ?? "0");
          const backoffMs =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(retryAfter * 1000, 10000)
              : (attempt + 1) * 600;
          lastError = new Error(
            `Upstream source returned HTTP ${status} (${safeUrl.hostname})`
          );
          if (attempt < this.maxRetries) {
            await this.sleepImpl(backoffMs);
            continue;
          }
          throw lastError;
        }

        if (status < 200 || status >= 300 || jsonBody === null) {
          throw new Error(
            `Upstream source rejected request with HTTP ${status} (${safeUrl.hostname})`
          );
        }

        return jsonBody;
      } catch (err) {
        lastError =
          err instanceof Error ? err : new Error("Unknown HTTP client error");
        if (attempt < this.maxRetries) {
          await this.sleepImpl((attempt + 1) * 500);
          continue;
        }
        throw lastError;
      }
    }

    throw lastError ?? new Error("Request failed");
  }
}
