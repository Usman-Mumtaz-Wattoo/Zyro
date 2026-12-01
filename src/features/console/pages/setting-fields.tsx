import type { SettingField } from "../settings-schema";
import { styles as s } from "../ui";

export function SettingFields({ fields, values, only }: { fields: SettingField[]; values: Record<string, unknown>; only?: string[] }) {
  const list = only ? fields.filter(f => only.includes(f.key)) : fields;
  const v = (k: string) => values[k];
  return <div className={s.formGrid}>{list.map(f => {
    const id = `set-${f.key}`;
    if (f.type === "boolean") return <label key={f.key} className={`${s.check} ${s.full}`} htmlFor={id}>
      <input id={id} type="checkbox" name={f.key} defaultChecked={v(f.key) === true}/><span><span style={{ fontWeight: 500 }}>{f.label}</span>{f.help && <><br/><span className={s.help}>{f.help}</span></>}</span></label>;
    const wide = f.type === "textarea";
    return <label key={f.key} className={`${s.field} ${wide ? s.full : ""}`} htmlFor={id}><span className={s.label}>{f.label}</span>
      {f.type === "select" ? <select id={id} className={s.select} name={f.key} defaultValue={String(v(f.key) ?? f.options[0]?.value ?? "")}>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        : f.type === "textarea" ? <textarea id={id} className={s.textarea} name={f.key} maxLength={f.max} placeholder={f.placeholder} defaultValue={String(v(f.key) ?? "")}/>
        : f.type === "number" ? <span className={s.row} style={{ flexWrap: "nowrap" }}><input id={id} className={s.input} type="number" name={f.key} min={f.min} max={f.max} step={1} defaultValue={v(f.key) === undefined ? "" : String(v(f.key))}/>{f.suffix && <span className={s.muted} style={{ whiteSpace: "nowrap", fontSize: 12 }}>{f.suffix}</span>}</span>
        : f.type === "list" ? <input id={id} className={s.input} name={f.key} defaultValue={Array.isArray(v(f.key)) ? (v(f.key) as string[]).join(", ") : ""}/>
        : <input id={id} className={s.input} type={f.type} name={f.key} maxLength={f.max} placeholder={f.placeholder} defaultValue={String(v(f.key) ?? "")}/>}
      {f.help && <span className={s.help}>{f.help}</span>}</label>;
  })}</div>;
}
