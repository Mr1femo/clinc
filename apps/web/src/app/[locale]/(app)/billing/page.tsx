"use client";

import { FormEvent, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";

export default function BillingPage() {
  const locale = useLocale();
  const [invoices, setInvoices] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [prices, setPrices] = useState<any[]>([]);
  const [form, setForm] = useState({ patientId: "", priceId: "" });

  async function load() {
    const inv = await api<any>("/billing/invoices?page=1&pageSize=50");
    setInvoices(Array.isArray(inv) ? inv : inv.items ?? []);
    setPatients((await api<any>("/patients?pageSize=100")).items ?? []);
    setPrices(await api("/billing/price-list"));
  }
  useEffect(() => { load(); }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    const price = prices.find((p) => p.id === form.priceId);
    await api("/billing/invoices", {
      method: "POST",
      body: JSON.stringify({
        patientId: form.patientId,
        items: [{ description: price.nameEn, unitPrice: Number(price.amount), quantity: 1 }],
      }),
    });
    load();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Billing</h1>
      <Card>
        <form className="grid md:grid-cols-3 gap-2" onSubmit={create}>
          <Field label="Patient">
            <Select value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} required>
              <option value="" />
              {patients.map((p) => <option key={p.id} value={p.id}>{p.fullNameEn}</option>)}
            </Select>
          </Field>
          <Field label="Item">
            <Select value={form.priceId} onChange={(e) => setForm({ ...form, priceId: e.target.value })} required>
              <option value="" />
              {prices.map((p) => <option key={p.id} value={p.id}>{p.nameEn} · {p.amount}</option>)}
            </Select>
          </Field>
          <div className="flex items-end"><Button type="submit">Issue invoice</Button></div>
        </form>
      </Card>
      {invoices.map((inv) => (
        <Card key={inv.id} className="flex justify-between items-center">
          <div>
            <div className="font-medium">{inv.invoiceNumber}</div>
            <div className="text-sm">{locale === "ar" ? inv.patient.fullNameAr : inv.patient.fullNameEn} · {inv.total} / paid {inv.paid}</div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={statusTone(inv.status)}>{inv.status}</Badge>
            {inv.status !== "PAID" && inv.status !== "VOID" ? (
              <Button
                variant="outline"
                onClick={async () => {
                  const balance = Number(inv.total) - Number(inv.paid);
                  await api(`/billing/invoices/${inv.id}/payments`, {
                    method: "POST",
                    body: JSON.stringify({ amount: balance, method: "CASH" }),
                  });
                  load();
                }}
              >
                Pay balance
              </Button>
            ) : null}
          </div>
        </Card>
      ))}
    </div>
  );
}
