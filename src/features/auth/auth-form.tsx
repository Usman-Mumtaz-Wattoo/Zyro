"use client";
import { useActionState, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { signIn, signUp, type AuthState } from "./actions";

export function AuthForm({ mode, configured, next }: { mode: "login" | "register"; configured: boolean; next?: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "login" ? signIn : signUp, {});
  const [showPassword, setShowPassword] = useState(false);
  return <form action={action} className="form-stack">
    {next && <input type="hidden" name="next" value={next} />}
    <label>{mode === "login" ? "Email" : "Email address"}<input name="email" type="email" autoComplete="email" maxLength={254} required placeholder={mode === "login" ? "username@gmail.com" : "you@business.com"} /></label>
    <label>Password<span className="password-field"><input name="password" type={showPassword ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} maxLength={128} required placeholder={mode === "login" ? "••••••••" : undefined} /><button type="button" className="password-reveal" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></span></label>
    {mode === "login" && <Link className="login-recovery" href="/forgot-password">Forgot Password?</Link>}
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status" className="notice">{state.message}</p>}
    {!configured && <p className="notice">Account access becomes available after the new database is connected.</p>}
    <button className="button" disabled={pending || !configured}>{pending ? "Please wait…" : mode === "login" ? "Sign in" : "Create your account"}</button>
  </form>;
}
