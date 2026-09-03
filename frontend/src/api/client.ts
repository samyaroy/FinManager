/**
 * The one place the app talks to the network.
 *
 * Responsibilities: attach auth, refresh a stale token once and replay the
 * request, and normalise every failure into `ApiError` so the UI can say what
 * failed and when it last worked rather than showing a bare spinner
 * (DESIGN.md §10).
 *
 * With `VITE_API_URL` unset it serves the fixture dataset instead. Nothing else
 * in the codebase knows the difference.
 */

import { FIXTURES } from "./fixtures";

const BASE_URL = import.meta.env.VITE_API_URL ?? "";
export const USING_FIXTURES = BASE_URL === "";

/** Normalised failure. `provider` is set when a price source is the cause. */
export class ApiError extends Error {
  readonly status: number;
  readonly provider?: string;
  /** When this source last succeeded — the banner says so instead of a spinner. */
  readonly lastSuccess?: string;

  constructor(message: string, status: number, provider?: string, lastSuccess?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.provider = provider;
    this.lastSuccess = lastSuccess;
  }
}

let accessToken: string | null = null;
let refreshInFlight: Promise<void> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

async function refreshAccessToken(): Promise<void> {
  // Collapse concurrent 401s into one refresh; otherwise a page with eight
  // queries fires eight refreshes and rotates the token out from under itself.
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch(`${BASE_URL}/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new ApiError("Session expired", 401);
      const body = (await response.json()) as { accessToken: string };
      accessToken = body.accessToken;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (USING_FIXTURES) return fixtureResponse<T>(path, options);

  const send = async (): Promise<Response> =>
    fetch(`${BASE_URL}${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      signal: options.signal,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

  let response: Response;
  try {
    response = await send();
  } catch {
    // Status 0 means the request never landed, which is a different problem
    // from a 500 and the UI phrases it differently.
    throw new ApiError("Could not reach the server. Check that the API is running.", 0);
  }

  if (response.status === 401 && accessToken) {
    await refreshAccessToken();
    response = await send();
  }

  if (!response.ok) throw await normaliseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function normaliseError(response: Response): Promise<ApiError> {
  let detail = response.statusText || "Request failed";
  let provider: string | undefined;
  let lastSuccess: string | undefined;
  try {
    const body = (await response.json()) as {
      detail?: string;
      provider?: string;
      lastSuccess?: string;
    };
    detail = body.detail ?? detail;
    provider = body.provider;
    lastSuccess = body.lastSuccess;
  } catch {
    // A non-JSON error body is still an error; the status carries the meaning.
  }
  return new ApiError(detail, response.status, provider, lastSuccess);
}

// --------------------------------------------------------------- fixtures

/** Small delay so loading skeletons are exercised rather than skipped. */
const FIXTURE_LATENCY_MS = 220;

function fixtureResponse<T>(path: string, options: RequestOptions): Promise<T> {
  const [pathname] = path.split("?");
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (options.method === "POST" && pathname === "/v1/accounts") {
        const input = options.body as {
          institution: string;
          nickname: string;
          branch: string;
          holder: "first" | "second" | "joint";
          purpose: string;
          thresholdMode: "none" | "floor" | "target";
          threshold: string | null;
          openingBalance: string;
          balanceAsOf: string;
        };
        const id = globalThis.crypto.randomUUID();
        const accounts = FIXTURES["/v1/accounts"] as Array<Record<string, unknown>>;
        accounts.push({
          id,
          institution: input.institution,
          nickname: input.nickname,
          purpose: input.purpose,
          branch: input.branch,
          holder: input.holder === "joint" ? "Joint" : "Single",
          status: "active",
          balance: { amount: input.openingBalance, currency: "INR" },
          thresholdMode: input.thresholdMode === "target" ? "target" : "floor",
          threshold: input.threshold
            ? { amount: input.threshold, currency: "INR" }
            : null,
          lastUpdated: input.balanceAsOf,
          categoryKey: "savings",
        });
        resolve({ id } as T);
        return;
      }
      // Other writes are accepted and echoed; their fixture collections stay read-only.
      if (options.method && options.method !== "GET") {
        resolve({ ok: true } as T);
        return;
      }
      if (!(pathname in FIXTURES)) {
        reject(new ApiError(`No fixture for ${pathname}`, 404));
        return;
      }
      resolve(FIXTURES[pathname] as T);
    }, FIXTURE_LATENCY_MS);
  });
}
