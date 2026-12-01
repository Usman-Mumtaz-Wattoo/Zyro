import { Activity, Building2, ChartNoAxesCombined, CreditCard, Files, Layers, LayoutDashboard, Settings, Tags, Users } from "lucide-react";

export const sections = [
  { slug:"", name:"Overview", icon:LayoutDashboard, description:"Control Center access and platform status." },
  { slug:"businesses", name:"Businesses", icon:Building2, description:"Registered businesses, branches, teams, products and subscriptions." },
  { slug:"users", name:"Users", icon:Users, description:"Accounts, sign-in activity and business membership." },
  { slug:"subscriptions", name:"Subscriptions", icon:Layers, description:"Manage assigned organization subscriptions." },
  { slug:"trial-configuration", name:"Trial Configuration", icon:Settings, description:"Configure new business trials." },
  { slug:"plans-and-pricing", name:"Plans and Pricing", icon:Tags, description:"Manage published plans, pricing and features." },
  { slug:"payments", name:"Payments", icon:CreditCard, description:"Reported ZYRO subscription payments awaiting settlement verification." },
  { slug:"invoices", name:"Invoices", icon:Files, description:"Billing invoice readiness and actual issuance status." },
  { slug:"revenue-analytics", name:"Revenue Analytics", icon:ChartNoAxesCombined, description:"Verified subscription revenue readiness." },
  { slug:"settings", name:"Settings", icon:Settings, description:"Platform configuration and security overview." },
  { slug:"audit-logs", name:"Audit Logs", icon:Activity, description:"Recorded platform and business activity." },
] as const;
