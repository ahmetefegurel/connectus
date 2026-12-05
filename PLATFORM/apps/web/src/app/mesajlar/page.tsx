"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

function Conversations() {
  const [rows, setRows] = useState<{ id: string; lastMessageAt: string; counterpart?: { legalName: string } }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api("/conversations").then(setRows).catch((e) => setError(errMsg(e)));
  }, []);
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <h1>Mesajlar</h1>
      <p className="subtle">IBAN, telefon ve “elden” gibi platform dışı girişimler maskelenir ve AI ile işaretlenir; mesaj engellenmez.</p>
      <ErrorBox error={error} />
      {rows?.length === 0 && <div className="card empty">Henüz mesaj yok.</div>}
      {rows?.map((c) => (
        <Link key={c.id} href={`/mesajlar/${c.id}`} className="card row-between" style={{ padding: "18px 22px" }}>
          <strong>{c.counterpart?.legalName}</strong>
          <span className="subtle">{new Date(c.lastMessageAt).toLocaleString("tr-TR")}</span>
        </Link>
      ))}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <RequireRole roles={["BUYER", "SELLER"]}>
      <Conversations />
    </RequireRole>
  );
}
