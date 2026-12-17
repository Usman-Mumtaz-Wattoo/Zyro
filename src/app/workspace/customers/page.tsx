import { singleValueParams } from "@/lib/query-params";
import { ContactRound as SectionIcon } from "lucide-react";
import Link from "next/link";
import{requireWorkspace}from"@/lib/permissions/workspace";
import{CustomerForm}from"@/features/customers/customer-form";
import { getPageRange, getPageWindow } from "@/lib/page-window";
export default async function Customers({searchParams}:{searchParams: Promise<Record<string, string | string[] | undefined>>}){
 const{client,organizationId}=await requireWorkspace("sales.read");const p=singleValueParams(await searchParams);const q=(p.q??"").trim().slice(0,100);const page=Math.max(1,Number.parseInt(p.page??"1",10)||1);
 const [from, through] = getPageRange(page);
 const result = q
   ? await client.rpc("search_workspace_customers", { p_org: organizationId, p_search: q, p_offset: from, p_limit: through - from + 1 })
   : await client.from("customers").select("id,full_name,phone,email").eq("organization_id", organizationId)
     .order("full_name").order("id").range(from, through);
 const { data, error } = result;
 if(error)throw new Error("Unable to load customers");const{items:customers,hasNextPage}=getPageWindow((data ?? []) as { id: string; full_name: string; phone: string | null; email: string | null }[]);
 return <main className="workspace workspace-panel"><Link className="eyebrow" href="/workspace">← WORKSPACE</Link><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Customers</h1><p className="muted">Customer contacts stay within your business.</p></div><div className="header-actions"><Link className="button secondary" prefetch={false} href="/workspace/customers/khata">Khata</Link><Link className="button secondary" prefetch={false} href="/workspace/customers/loyalty">Loyalty &amp; segments</Link></div></header><div className="content-columns"><section className="setup-card"><h2>Customer list</h2><form className="search-bar"><label>Search by name<input name="q" defaultValue={q} maxLength={100} placeholder="Find a customer…"/></label><button className="button">Search</button></form><div className="table-wrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th></tr></thead><tbody>{customers.map(c=><tr key={c.id}><td><Link prefetch={false} href={`/workspace/customers/${c.id}`}>{c.full_name}</Link></td><td>{c.phone??"—"}</td><td>{c.email??"—"}</td></tr>)}</tbody></table>{!customers.length&&<p className="empty-state">{q?"No customers match this search.":"No customer records yet."}</p>}</div><nav className="pagination">{page>1&&<Link href={`?${new URLSearchParams({page:String(page-1),q})}`}>← Previous</Link>}<span>Page {page}</span>{hasNextPage&&<Link href={`?${new URLSearchParams({page:String(page+1),q})}`}>Next →</Link>}</nav></section><aside className="setup-card"><h2>Add customer</h2><p className="muted">Customer details are optional at checkout.</p><CustomerForm/></aside></div></main>;
}
