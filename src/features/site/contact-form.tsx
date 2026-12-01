"use client";
import { useState, type FormEvent } from "react";
import { Send } from "lucide-react";
import { company } from "./company";
import styles from "./site.module.css";

const topics = ["Sales and pricing", "Help with my account", "Billing and payments", "Feature request", "Privacy or data request", "Something else"];

/** Composes an email in the visitor's own mail app. Nothing is sent from the website. */
export function ContactForm() {
  const [opened, setOpened] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const subject = `[${value("topic")}] ${value("business") || value("name")}`;
    const body = [value("message"), "", "—", `Name: ${value("name")}`, value("business") && `Business: ${value("business")}`, value("phone") && `Phone: ${value("phone")}`].filter(line => line !== "").join("\n");
    window.location.href = `mailto:${company.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setOpened(true);
  }
  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.formRow}>
      <label className={styles.field}><span className={styles.label}>Your name</span><input className={styles.input} name="name" autoComplete="name" required maxLength={120} /></label>
      <label className={styles.field}><span className={styles.label}>Business name <small>(optional)</small></span><input className={styles.input} name="business" autoComplete="organization" maxLength={160} /></label>
    </div>
    <div className={styles.formRow}>
      <label className={styles.field}><span className={styles.label}>Phone <small>(optional)</small></span><input className={styles.input} name="phone" type="tel" autoComplete="tel" maxLength={30} placeholder="03xx xxxxxxx" /></label>
      <label className={styles.field}><span className={styles.label}>Topic</span><select className={styles.select} name="topic" defaultValue={topics[0]}>{topics.map(t => <option key={t}>{t}</option>)}</select></label>
    </div>
    <label className={styles.field}><span className={styles.label}>How can we help?</span><textarea className={styles.textarea} name="message" required minLength={10} maxLength={3000} placeholder="Tell us about your shop and what you need." /></label>
    <div className={styles.actions}><button className={`${styles.btn} ${styles.btnPrimary}`} type="submit"><Send size={17} aria-hidden="true" /> Write the email</button></div>
    <p className={styles.formNote} role="status">{opened
      ? <>Your email app should now be open with the message ready. If nothing happened, write to <a href={`mailto:${company.email}`}>{company.email}</a> directly.</>
      : <>This opens your own email app with the message filled in, so you keep a copy. We usually reply within one working day.</>}</p>
  </form>;
}
