export interface User {
  id: string;
  email: string;
  full_name: string;
  role: string;
  scope: string | null;
  lang: string;
  totp_enabled: boolean;
}

const BASE = "/api/v1";
const KEY = "agriconnect.session";
interface Session {
  access_token: string;
  refresh_token: string;
  user: User;
}

let session: Session | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
})();
const listeners = new Set<() => void>();

export function setSession(s: Session | null) {
  session = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  listeners.forEach((f) => f());
}
export const currentUser = () => session?.user ?? null;
export const accessToken = () => session?.access_token ?? "";
export const onSession = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

/** status 0 = the server could not be reached. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session?.refresh_token }),
    });
    if (!res.ok) {
      if (res.status === 401) setSession(null);
      return false;
    }
    setSession(await res.json());
    return true;
  })()
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function send(path: string, init: RequestInit, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (session) headers.set("Authorization", `Bearer ${session.access_token}`);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(BASE + path, { ...init, headers });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0);
  }
  if (res.status === 401 && session && retry && !path.startsWith("/auth/") && (await refresh())) return send(path, init, false);
  if (res.ok) return res;
  if (res.status >= 502 && res.status <= 504) throw new ApiError("The server is not responding.", 0);
  let message = `Something went wrong (${res.status}).`,
    code: string | undefined;
  try {
    const d = (await res.json()).detail;
    if (typeof d === "string") message = d;
    else if (Array.isArray(d)) message = d.map((x) => `${x.loc?.at(-1) ?? "field"}: ${x.msg}`).join(". ");
    else if (d?.message) {
      message = d.message;
      code = d.code;
    }
  } catch {
    /* keep default */
  }
  throw new ApiError(message, res.status, code);
}

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await send(path, { method, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
  return res.status === 204 ? (undefined as T) : res.json();
}
export const apiBlob = async (path: string) => (await send(path, {})).blob();

export async function login(email: string, password: string, code?: string) {
  setSession(await api("/auth/login", "POST", { email, password, code }));
}
export async function logout() {
  const token = session?.refresh_token;
  setSession(null);
  if (token) await api("/auth/logout", "POST", { refresh_token: token }).catch(() => {});
}
export async function saveBlob(path: string, filename: string) {
  const url = URL.createObjectURL(await apiBlob(path));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
