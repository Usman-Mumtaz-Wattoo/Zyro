"use client";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { changeMemberRole, saveRole, setMemberActive, setRoleActive, type RoleState } from "./role-actions";

export type RoleChoice = { value: string; label: string };
export type CatalogPermission = { key: string; category: string; label: string; description: string; delegable: boolean };
const idle: RoleState = {};
function useRefreshOnSuccess(state: RoleState) {
  const router = useRouter();
  useEffect(() => { if (state.message) router.refresh(); }, [router, state]);
}

function Feedback({ state }: { state: RoleState }) {
  return <>{state.error && <p role="alert" className="error">{state.error}</p>}{state.message && <p role="status" className="small-note">{state.message}</p>}</>;
}

export function MemberRoleForm({ userId, current, choices }: { userId: string; current: string; choices: RoleChoice[] }) {
  const [state, action, pending] = useActionState(changeMemberRole, idle);
  useRefreshOnSuccess(state);
  return <form action={action} className="header-actions">
    <input type="hidden" name="userId" value={userId} />
    <select name="choice" defaultValue={current} aria-label="Role">{choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
    <button className="button secondary" disabled={pending}>{pending ? "Saving..." : "Save"}</button>
    <Feedback state={state} />
  </form>;
}

export function MemberActiveForm({ userId, active }: { userId: string; active: boolean }) {
  const [state, action, pending] = useActionState(setMemberActive, idle);
  useRefreshOnSuccess(state);
  return <form action={action}>
    <input type="hidden" name="userId" value={userId} /><input type="hidden" name="active" value={String(!active)} />
    <button className="button secondary" disabled={pending}>{pending ? "Working..." : active ? "Deactivate" : "Reactivate"}</button>
    <Feedback state={state} />
  </form>;
}

export function RoleActiveForm({ roleId, active }: { roleId: string; active: boolean }) {
  const [state, action, pending] = useActionState(setRoleActive, idle);
  useRefreshOnSuccess(state);
  return <form action={action}>
    <input type="hidden" name="roleId" value={roleId} /><input type="hidden" name="active" value={String(!active)} />
    <button className="button secondary" disabled={pending}>{pending ? "Working..." : active ? "Deactivate" : "Activate"}</button>
    <Feedback state={state} />
  </form>;
}

export function RoleEditor({ catalog, role }: { catalog: CatalogPermission[]; role?: { id: string; name: string; description: string; permissions: string[] } }) {
  const [state, action, pending] = useActionState(saveRole, idle);
  useRefreshOnSuccess(state);
  const groups = [...new Set(catalog.filter(p => p.delegable).map(p => p.category))];
  return <form action={action} className="form-stack">
    {role && <input type="hidden" name="roleId" value={role.id} />}
    <label>Role name<input name="name" required minLength={2} maxLength={60} defaultValue={role?.name} placeholder="e.g. Shift lead" /></label>
    <label>Description<input name="description" maxLength={240} defaultValue={role?.description} placeholder="What this role is for (optional)" /></label>
    {groups.map(group => <fieldset className="branch-picker" key={group}><legend>{group}</legend>
      {catalog.filter(p => p.delegable && p.category === group).map(p => <label key={p.key} className="checkbox" title={p.description}>
        <input type="checkbox" name="permissions" value={p.key} defaultChecked={role?.permissions.includes(p.key)} />{p.label}
      </label>)}
    </fieldset>)}
    <Feedback state={state} />
    <button className="button" disabled={pending}>{pending ? "Saving..." : role ? "Save role" : "Create role"}</button>
  </form>;
}
