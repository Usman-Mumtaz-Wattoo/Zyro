"use client";
import { Building2 } from "lucide-react";
import s from "../console.module.css";
import { useToast } from "../client";

/** Businesses self-register; the owner shares the registration link with a new customer. */
export function CopyRegistration() {
  const toast = useToast();
  return <button type="button" className={`${s.btn} ${s.primary}`} title="Businesses register themselves. Copies the registration link to share."
    onClick={() => { const url = `${window.location.origin}/register`; navigator.clipboard?.writeText(url).then(() => toast("success", `Registration link copied: ${url}`), () => toast("error", "Copy failed. Share " + url)); }}>
    <Building2 size={15}/>Add business</button>;
}
