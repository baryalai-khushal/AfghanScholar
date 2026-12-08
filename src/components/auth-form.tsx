"use client";

import Link from "next/link";
import { MailCheck, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { authCopy, authError } from "@/lib/auth-copy";
import { pathFor, type Locale } from "@/lib/i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export const authModes = ["login", "register", "verify", "forgot", "reset"] as const;
type Mode = typeof authModes[number];

export function AuthForm({ locale, mode, notice }: { locale: Locale; mode: Mode; notice?: "verified" | "resetDone" }) {
  const m = authCopy(locale);
  const [token, setToken] = useState<string>();
  const [ready, setReady] = useState(false);
  const [mfa, setMfa] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const direct = mode === "verify" || mode === "reset";
  const emailOnly = mode === "register" || mode === "forgot";
  const base = pathFor(locale, "/auth/");
  const retry = mode === "verify" ? "register" : "forgot";

  useEffect(() => {
    if (direct) {
      const value = new URLSearchParams(location.hash.slice(1)).get("token");
      if (value && /^[\w-]{43}$/.test(value)) setToken(value);
      if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    }
    setReady(true);
  }, [direct]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setMessage("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (direct && password !== form.get("confirm")) { setMessage(m.mismatch); return; }
    const body = emailOnly ? { email: form.get("email"), locale } : mode === "login" ?
      { email: form.get("email"), password, code: mfa ? form.get("code") : undefined } :
      { token, password, ...(mode === "verify" ? { displayName: form.get("name"), role: form.get("role") } : {}) };
    setBusy(true);
    try {
      const response = await fetch("/api/v1/auth/" + mode, { method: "POST",
        headers: { "Content-Type": "application/json", "Accept-Language": locale }, body: JSON.stringify(body) });
      if (response.ok) {
        if (emailOnly) setSent(true);
        else if (mode === "login") location.assign(pathFor(locale, "/account"));
        else location.assign(base + "login?done=" + (mode === "verify" ? "verified" : "reset"));
        return;
      }
      const error = await response.json();
      if (error.code === "MFA_REQUIRED") setMfa(true);
      else if (direct && error.code === "INVALID_LINK") setToken(undefined);
      else setMessage(error.code === "INVALID_INPUT" ? error.title : authError(locale, error.code, mfa));
    } catch { setMessage(m.unavailable); }
    finally { setBusy(false); }
  }

  return <div className="auth-layout">
    <aside className="auth-aside"><ShieldCheck size={30} aria-hidden /><span>AfghanScholar</span></aside>
    <section className="auth-panel" aria-labelledby="auth-heading" data-auth-ready={ready}>
      {sent ? <><MailCheck size={28} aria-hidden /><h1 id="auth-heading">{m.checkEmail}</h1>
        <p role="status">{m.mailHint}</p><Link className="text-link" href={base + "login"}>{m.login}</Link></> : <>
        <h1 id="auth-heading">{m[mode]}</h1><p>{m[mode === "register" ? "registerHint" : mode === "login" ? "loginHint" :
          mode === "forgot" ? "forgotHint" : mode === "verify" ? "verifyHint" : "resetHint"]}</p>
        {notice && <p className="auth-success" role="status">{m[notice]}</p>}
        {direct && ready && !token ? <><p className="field-error" role="alert">{m.invalidLink}</p>
          <Link className="text-link" href={base + retry}>{m[retry]}</Link></> :
          <form className="auth-form" method="post" onSubmit={submit}>
            {!direct && <label className="field">{m.email}<Input type="email" name="email" dir="ltr"
              autoComplete={mode === "login" ? "username" : "email"} required maxLength={254} /></label>}
            {mode === "verify" && <>
              <label className="field">{m.name}<Input name="name" dir="auto" autoComplete="name" required maxLength={120} /></label>
              <label className="field">{m.role}<select name="role" className="input"><option value="STUDENT">{m.student}</option>
                <option value="RESEARCHER">{m.researcher}</option></select></label>
            </>}
            {!emailOnly && <label className="field">{m.password}<Input name="password" type="password" required
              minLength={direct ? 15 : undefined} maxLength={128} autoComplete={direct ? "new-password" : "current-password"}
              aria-describedby={direct ? "password-hint" : undefined} />
              {direct && <span id="password-hint" className="auth-hint">{m.passwordHint}</span>}</label>}
            {direct && <label className="field">{m.confirm}<Input name="confirm" type="password" required
              minLength={15} maxLength={128} autoComplete="new-password" /></label>}
            {mfa && <label className="field">{m.authenticator}<Input name="code" inputMode="numeric" dir="ltr"
              autoComplete="one-time-code" minLength={6} maxLength={6} pattern="[0-9]{6}" required />
              <span className="auth-hint">{m.codeHint}</span></label>}
            {message && <p className="field-error" role="alert">{message}</p>}
            <Button type="submit" disabled={!ready || busy || (direct && !token)}>{emailOnly ? m.send : m[mode]}</Button>
          </form>}
        {!direct && <nav className="auth-links" aria-label={m.account}>
          {mode !== "login" && <Link className="text-link" href={base + "login"}>{m.login}</Link>}
          {mode !== "register" && <Link className="text-link" href={base + "register"}>{m.register}</Link>}
          {mode === "login" && <Link className="text-link" href={base + "forgot"}>{m.forgot}</Link>}
        </nav>}
      </>}
    </section>
  </div>;
}
