"use client";

import { FormEvent, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { api } from "@/lib/api";
import { Button, Card, Field, Input, Select } from "@/components/ui/ui";

export default function DepartmentsPage() {
  const locale = useLocale();
  const [rows, setRows] = useState<any[]>([]);
  const [form, setForm] = useState({ type: "CLINIC", code: "", nameAr: "", nameEn: "" });
  async function load() {
    setRows(await api("/departments"));
  }
  useEffect(() => { load(); }, []);
  async function create(e: FormEvent) {
    e.preventDefault();
    await api("/departments", { method: "POST", body: JSON.stringify(form) });
    load();
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Departments</h1>
      <Card>
        <form className="grid md:grid-cols-5 gap-2" onSubmit={create}>
          <Field label="Type">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {["CLINIC","LABORATORY","PHARMACY","NURSING","RADIOLOGY","ADMIN","OTHER"].map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Code"><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></Field>
          <Field label="Name AR"><Input value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} required /></Field>
          <Field label="Name EN"><Input value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} required /></Field>
          <div className="flex items-end"><Button type="submit">Create</Button></div>
        </form>
      </Card>
      <Card>
        {rows.map((d) => (
          <div key={d.id} className="py-2 border-b border-[var(--line)] text-sm flex justify-between">
            <span>{d.code} · {locale === "ar" ? d.nameAr : d.nameEn}</span>
            <span>{d.type}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
