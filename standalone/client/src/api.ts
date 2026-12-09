// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. The wrapper injects the login session token (kept in
// localStorage) into every call so the server can check who is logged in.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

const TOKEN_KEY = "pk-garagem-session";

export function getSessionToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable; session simply won't persist
  }
}

const raw = createActionClient<typeof Actions>();
type RawApi = typeof raw;

const handler: ProxyHandler<RawApi> = {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver) as unknown;
    if (typeof value !== "function") return value;
    return (args: Record<string, unknown> = {}) => {
      const token = getSessionToken();
      const fn = value as (a: Record<string, unknown>) => unknown;
      return fn({ ...args, ...(token ? { session: token } : {}) });
    };
  },
};

export const api = new Proxy(raw, handler);

export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
