"use client";

import { useEffect, useState } from "react";
import { PageHead } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import type { Address } from "../types";

const KEY = "th_addresses";
const EMPTY: Omit<Address, "id" | "isDefault"> = { label: "", fullName: "", phone: "", city: "", district: "", line: "" };

function load(): Address[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export default function BuyerAddresses() {
  const [list, setList] = useState<Address[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setList(load()), []);
  const save = (next: Address[]) => {
    localStorage.setItem(KEY, JSON.stringify(next));
    setList(next);
  };

  const startEdit = (a?: Address) => {
    setError(null);
    setEditing(a ? a.id : "new");
    setForm(a ? { label: a.label, fullName: a.fullName, phone: a.phone, city: a.city, district: a.district, line: a.line } : EMPTY);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const phone = form.phone.replace(/\D/g, "");
    if (!/^0?5\d{9}$|^0?[2-4]\d{9}$/.test(phone)) return setError("Telefonu 05XX XXX XX XX biçiminde girin.");
    if (form.line.trim().length < 5) return setError("Açık adres en az 5 karakter olmalı.");
    const clean = { ...form, phone, label: form.label.trim() || "Adres" };
    if (editing === "new") {
      save([...list, { ...clean, id: crypto.randomUUID(), isDefault: list.length === 0 }]);
    } else {
      save(list.map((a) => (a.id === editing ? { ...a, ...clean } : a)));
    }
    setEditing(null);
  };

  const remove = (id: string) => {
    const rest = list.filter((a) => a.id !== id);
    if (rest.length && !rest.some((a) => a.isDefault)) rest[0] = { ...rest[0]!, isDefault: true };
    save(rest);
  };

  const field = (k: keyof typeof EMPTY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field">
      <label htmlFor={`a-${k}`}>{label}</label>
      <input id={`a-${k}`} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} />
    </div>
  );

  return (
    <div className="stack">
      <PageHead eyebrow="Hesabım · Hesap" title="Teslimat" accent="adresleri">
        {editing === null && <button className="btn btn-primary" onClick={() => startEdit()}>Yeni adres ekle</button>}
      </PageHead>
      <p className="subtle">Adres defteri bu tarayıcıda saklanır. Ödeme adımında adresi siparişe ayrıca girersiniz.</p>

      {editing !== null && (
        <form className="card stack" onSubmit={submit}>
          <h3 style={{ margin: 0 }}>{editing === "new" ? "Yeni adres" : "Adresi düzenle"}</h3>
          <div className="grid-2">
            {field("label", "Adres adı", { placeholder: "Mağaza, Depo…" })}
            {field("fullName", "Teslim alacak kişi", { required: true, minLength: 2 })}
            {field("phone", "Telefon", { required: true, inputMode: "tel", placeholder: "05XX XXX XX XX" })}
            {field("city", "İl", { required: true })}
            {field("district", "İlçe", { required: true })}
          </div>
          {field("line", "Açık adres", { required: true, placeholder: "Mahalle, cadde, no, daire" })}
          <ErrorBox error={error} />
          <div className="row">
            <button className="btn btn-primary" type="submit">Adresi kaydet</button>
            <button className="btn btn-ghost" type="button" onClick={() => setEditing(null)}>Vazgeç</button>
          </div>
        </form>
      )}

      {list.length === 0 && editing === null && <div className="card empty">Kayıtlı adresiniz yok.</div>}
      <div className="grid-2">
        {list.map((a) => (
          <div key={a.id} className="card stack" style={{ gap: 0 }}>
            <div className="row-between">
              <strong>{a.label}</strong>
              {a.isDefault ? <span className="badge badge-brand">Varsayılan</span> : null}
            </div>
            <p className="muted" style={{ margin: "8px 0 0" }}>
              {a.fullName} · <span className="num">{a.phone}</span>
              <br />
              {a.line}
              <br />
              {a.district} / {a.city}
            </p>
            <div className="row" style={{ marginTop: 12, flexWrap: "wrap" }}>
              <button className="btn btn-sm" onClick={() => startEdit(a)}>Düzenle</button>
              {!a.isDefault && (
                <button className="btn btn-sm btn-ghost" onClick={() => save(list.map((x) => ({ ...x, isDefault: x.id === a.id })))}>
                  Varsayılan yap
                </button>
              )}
              <button className="btn btn-sm btn-ghost" onClick={() => remove(a.id)}>Adresi sil</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
