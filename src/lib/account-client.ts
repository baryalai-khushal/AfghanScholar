export async function accountWrite(path: string, method: "POST" | "PUT" | "DELETE", body?: unknown, additionalHeaders?: Record<string, string>) {
  const csrf = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!csrf.ok) return csrf;
  const { data } = await csrf.json();
  return fetch("/api/v1/" + path, { method, headers: { "X-CSRF-Token": data.token, "Accept-Language": document.documentElement.lang, ...additionalHeaders,
    ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body) });
}
