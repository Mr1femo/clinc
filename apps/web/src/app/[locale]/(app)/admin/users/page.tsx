"use client";

import { FormEvent, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button, Card, Field, Input, Select } from "@/components/ui/ui";

export default function UsersPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [depts, setDepts] = useState<any[]>([]);
  const [form, setForm] = useState({ email: "", password: "Password123!", fullNameAr: "", fullNameEn: "", roleKey: "DOCTOR", departmentId: "" });

  async function load() {
    setRows(await api("/users"));
    setRoles(await api("/roles"));
    setDepts(await api("/departments"));
  }
  useEffect(() => {
    load();
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    await api("/users", { method: "POST", body: JSON.stringify(form) });
    load();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Users</h1>
      <Card>
        <form className="grid md:grid-cols-3 gap-2" onSubmit={create}>
          <Field label="Email"><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field>
          <Field label="Name AR"><Input value={form.fullNameAr} onChange={(e) => setForm({ ...form, fullNameAr: e.target.value })} required /></Field>
          <Field label="Name EN"><Input value={form.fullNameEn} onChange={(e) => setForm({ ...form, fullNameEn: e.target.value })} required /></Field>
          <Field label="Role">
            <Select value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value })}>
              {roles.map((r) => <option key={r.id} value={r.key}>{r.key}</option>)}
            </Select>
          </Field>
          <Field label="Department">
            <Select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
              <option value="" />
              {depts.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
            </Select>
          </Field>
          <div className="flex items-end"><Button type="submit">Create</Button></div>
        </form>
      </Card>
      <Card>
        {rows.map((u) => (
          <div key={u.id} className="py-2 border-b border-[var(--line)] text-sm flex justify-between">
            <span>{u.fullNameEn} · {u.email}</span>
            <span>{u.userRoles?.map((r: any) => r.role.key).join(", ")}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
