"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Clock, Eye, EyeOff, Inbox, Lock, Mail, MailCheck, RotateCcw, ShieldCheck, X } from "lucide-react";
import { requestPasswordReset, updatePassword, type AuthState } from "./actions";
import s from "./recovery.module.css";

function Submit({ pending, idle, busy, disabled }: { pending: boolean; idle: string; busy: string; disabled?: boolean }) {
  return <button className={s.submit} disabled={pending || disabled}>{pending ? <><span className={s.spinner} aria-hidden="true" />{busy}</> : <>{idle}<ArrowRight size={18} /></>}</button>;
}

function Alert({ children }: { children: React.ReactNode }) {
  return <p role="alert" className={s.alert}><AlertCircle size={17} />{children}</p>;
}

function RequestForm({ onReset }: { onReset: () => void }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [state, action, pending] = useActionState(async (prev: AuthState, form: FormData) => {
    const result = await requestPasswordReset(prev, form);
    if (result.message) setSentTo(String(form.get("email") ?? ""));
    return result;
  }, {} as AuthState);

  if (state.message) return <div className={s.state} role="status">
    <span className={s.orb}><MailCheck size={36} /></span>
    <h2 className={s.title}>Check your inbox</h2>
    <p className={s.subtitle} style={{ marginBottom: 14 }}>{state.message}</p>
    {sentTo && <span className={s.sentTo}><Mail size={15} />{sentTo}</span>}
    <ul className={s.tips}>
      <li><Inbox size={17} />Look in spam or promotions if it hasn&apos;t arrived within a few minutes.</li>
      <li><Clock size={17} />The link works once and expires after a short time.</li>
      <li><ShieldCheck size={17} />Open it on this device to choose your new password.</li>
    </ul>
    <button type="button" className={s.ghost} onClick={onReset}><RotateCcw size={16} />Use a different email</button>
  </div>;

  return <>
    <h2 className={s.title}>Reset your password</h2>
    <p className={s.subtitle}>Enter the email linked to your ZYRO account and we&apos;ll send you a secure link to choose a new password.</p>
    <form action={action} className={s.form} noValidate={false}>
      <label className={s.field}><span className={s.label}>Email address</span>
        <span className={s.control}><Mail size={18} />
          <input className={s.input} name="email" type="email" autoComplete="email" required maxLength={254} placeholder="you@business.com" autoFocus
            value={email} onChange={e => setEmail(e.target.value)} />
        </span></label>
      {state.error && <Alert>{state.error}</Alert>}
      <Submit pending={pending} idle="Send recovery link" busy="Sending link…" disabled={!email.trim()} />
    </form>
  </>;
}

export function ResetRequestForm() {
  const [attempt, setAttempt] = useState(0);
  return <RequestForm key={attempt} onReset={() => setAttempt(n => n + 1)} />;
}

function strength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return pw.length < 8 ? (pw ? 1 : 0) : Math.max(1, score);
}
const LABELS = ["", "Weak", "Fair", "Good", "Strong"];

function PasswordInput({ name, label, value, onChange, show, onToggle, hint }: {
  name: string; label: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void; hint?: string;
}) {
  return <label className={s.field}><span className={s.label}>{label}{hint && <small>{hint}</small>}</span>
    <span className={s.control}><Lock size={18} />
      <input className={s.input} name={name} type={show ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={128} required
        value={value} onChange={e => onChange(e.target.value)} placeholder="••••••••" />
      <button type="button" className={s.reveal} onClick={onToggle} aria-label={show ? "Hide password" : "Show password"} title={show ? "Hide password" : "Show password"}>
        {show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
    </span></label>;
}

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, {});
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const score = strength(password);
  const rules = [
    { ok: password.length >= 8, text: "At least 8 characters" },
    { ok: /[a-z]/.test(password) && /[A-Z]/.test(password), text: "Upper & lowercase" },
    { ok: /\d/.test(password), text: "A number" },
    { ok: /[^A-Za-z0-9]/.test(password), text: "A symbol" },
  ];
  const matches = confirm.length > 0 && confirm === password;
  return <>
    <h2 className={s.title}>Choose a new password</h2>
    <p className={s.subtitle}>Make it unique to ZYRO. You&apos;ll be signed in and taken to your workspace once it&apos;s saved.</p>
    <form action={action} className={s.form}>
      <PasswordInput name="password" label="New password" value={password} onChange={setPassword} show={show} onToggle={() => setShow(v => !v)} hint="8–128 characters" />
      <div className={`${s.field} ${score ? s[`s${score}` as "s1"] : ""}`} aria-live="polite">
        <div className={s.meter} aria-hidden="true"><i /><i /><i /><i /></div>
        <div className={s.meterLabel}><span>Password strength</span><strong className={s.meterText}>{password ? LABELS[score] : "—"}</strong></div>
      </div>
      <ul className={s.checks} aria-label="Password guidance">{rules.map(r => <li key={r.text} className={`${s.check} ${r.ok ? s.checkOk : ""}`}>
        <span>{r.ok && <Check size={11} strokeWidth={3} />}</span>{r.text}</li>)}</ul>
      <PasswordInput name="confirm" label="Confirm new password" value={confirm} onChange={setConfirm} show={show} onToggle={() => setShow(v => !v)} />
      {confirm && <p className={`${s.matchNote} ${matches ? s.matchOk : s.matchBad}`}>{matches ? <><Check size={14} />Passwords match</> : <><X size={14} />Passwords don&apos;t match yet</>}</p>}
      {state.error && <Alert>{state.error}</Alert>}
      <Submit pending={pending} idle="Update password" busy="Updating password…" disabled={password.length < 8 || !matches} />
    </form>
  </>;
}

export function RecoveryLinkMissing() {
  return <div className={s.state}>
    <span className={`${s.orb} ${s.orbWarn}`}><Clock size={34} /></span>
    <h2 className={s.title}>Open your recovery link</h2>
    <p className={s.subtitle}>To choose a new password, open the link from your recovery email on this device. Links work once and expire after a short time.</p>
    <Link href="/forgot-password" className={s.submit} style={{ textDecoration: "none" }}>Request a new link<ArrowRight size={18} /></Link>
    <Link href="/login" className={s.ghost}><ArrowLeft size={16} />Back to sign in</Link>
  </div>;
}
