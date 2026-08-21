"use client";

import { FormEvent, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/routing";
import { api } from "@/lib/api";
import { Avatar, Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";
import { Stethoscope } from "lucide-react";

const STATUSES = ["BOOKED", "ARRIVED", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;

export default function AppointmentsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { hasRole } = useAuth();
  const canManage = hasRole("RECEPTIONIST", "CENTER_ADMIN", "SUPER_ADMIN");
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [clinics, setClinics] = useState<any[]>([]);
  const [form, setForm] = useState({ patientId: "", doctorId: "", departmentId: "", startsAt: "", endsAt: "", reason: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusFilter, setStatusFilter] = useState("");
  const [doctorFilter, setDoctorFilter] = useState("");
  const [q, setQ] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({ ALL: 0 });

  async function load(nextPage = page) {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: String(pageSize) });
      if (date && !q) params.set("date", date);
      if (q) params.set("q", q);
      if (statusFilter) params.set("status", statusFilter);
      if (doctorFilter) params.set("doctorId", doctorFilter);
      const data = await api<{ items: any[]; total: number; page: number; pageSize: number }>(`/appointments?${params}`);
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setPage(data.page ?? nextPage);
      const allToday = await api<{ items: any[]; total: number }>(
        `/appointments?date=${date}&page=1&pageSize=100${doctorFilter ? `&doctorId=${doctorFilter}` : ""}`,
      );
      const map: Record<string, number> = { ALL: allToday.total ?? allToday.items.length };
      for (const s of STATUSES) map[s] = (allToday.items ?? []).filter((r) => r.status === s).length;
      setCounts(map);
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(1);
    api<any>("/patients?pageSize=100")
      .then((d) => setPatients(d.items ?? []))
      .catch(() => setPatients([]));
    api<any[]>("/doctors")
      .then(setDoctors)
      .catch(() => setDoctors([]));
    api<any[]>("/departments")
      .then((rows) => setClinics(rows.filter((d) => d.type === "CLINIC")))
      .catch(() => setClinics([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, statusFilter, doctorFilter]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const doc = doctors.find((d) => d.id === form.doctorId);
      await api("/appointments", {
        method: "POST",
        body: JSON.stringify({
          patientId: form.patientId,
          doctorId: form.doctorId,
          departmentId: form.departmentId || doc?.homeClinicId || doc?.homeClinic?.id,
          startsAt: form.startsAt,
          endsAt: form.endsAt || undefined,
          reason: form.reason || undefined,
        }),
      });
      setForm({ patientId: "", doctorId: "", departmentId: "", startsAt: "", endsAt: "", reason: "" });
      setNotice(t("common.saved"));
      load(1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function act(path: string) {
    setError("");
    try {
      await api(path, { method: "POST" });
      setNotice(t("common.saved"));
      load(page);
    } catch (err: any) {
      setError(err.message);
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
      <aside className="space-y-5 rounded-2xl border border-line bg-white p-4 shadow-card">
        <div>
          <h2 className="mb-3 text-sm font-semibold">{t("common.status")}</h2>
          <div className="space-y-1">
            {[{ id: "", label: t("common.all") }, ...STATUSES.map((s) => ({ id: s, label: t(`status.${s}`) }))].map((s) => (
              <label key={s.id || "ALL"} className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-slate-50">
                <input
                  type="radio"
                  name="status"
                  className="accent-brand-500"
                  checked={statusFilter === s.id}
                  onChange={() => setStatusFilter(s.id)}
                />
                <span className="flex-1">{s.label}</span>
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-slate-100 px-1 text-[11px] text-muted">
                  {counts[s.id || "ALL"] ?? 0}
                </span>
              </label>
            ))}
          </div>
        </div>
        <Field label={t("common.time")}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div>
          <h2 className="mb-3 text-sm font-semibold">{t("common.doctor")}</h2>
          <div className="max-h-64 space-y-1 overflow-auto">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-slate-50">
              <input type="radio" name="doc" className="accent-brand-500" checked={!doctorFilter} onChange={() => setDoctorFilter("")} />
              <span>{t("common.all")}</span>
            </label>
            {doctors.map((d) => (
              <label key={d.id} className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-slate-50">
                <input
                  type="radio"
                  name="doc"
                  className="accent-brand-500"
                  checked={doctorFilter === d.id}
                  onChange={() => setDoctorFilter(d.id)}
                />
                <Avatar name={locale === "ar" ? d.fullNameAr : d.fullNameEn} size="sm" />
                <span className="truncate">{locale === "ar" ? d.fullNameAr : d.fullNameEn}</span>
              </label>
            ))}
          </div>
        </div>
      </aside>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{hasRole("DOCTOR") && !canManage ? t("common.queue") : t("nav.appointments")}</h1>
        </div>
        {error ? <p className="text-sm text-rose-600">{error}</p> : null}
        {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            load(1);
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} />
          <Button type="submit">{t("common.search")}</Button>
        </form>
        {canManage ? (
          <Card>
            <form className="grid gap-3 md:grid-cols-3" onSubmit={create}>
              <Field label={t("common.patient")} required>
                <Select value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} required>
                  <option value="" />
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.patientNumber ?? p.mrn} · {locale === "ar" ? p.fullNameAr : p.fullNameEn}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("common.doctor")} required>
                <Select value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value })} required>
                  <option value="" />
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {locale === "ar" ? d.fullNameAr : d.fullNameEn}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("common.clinic")}>
                <Select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
                  <option value="">{t("common.select")}</option>
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {locale === "ar" ? c.nameAr : c.nameEn}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("common.time")} required>
                <Input type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} required />
              </Field>
              <Field label={t("common.time")} hint={t("patient.optional")}>
                <Input type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
              </Field>
              <Field label={t("common.reason")}>
                <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </Field>
              <div className="flex items-end">
                <Button type="submit" disabled={saving}>
                  {saving ? t("common.saving") : t("common.create")}
                </Button>
              </div>
            </form>
          </Card>
        ) : null}

        <Card className="divide-y divide-line p-0">
          {loading ? <p className="p-6 text-sm text-muted">{t("common.loading")}</p> : null}
          {!loading && items.length === 0 ? <p className="p-6 text-sm text-muted">{t("common.empty")}</p> : null}
          {!loading &&
            items.map((a) => {
              const patientName = locale === "ar" ? a.patient.fullNameAr : a.patient.fullNameEn;
              const doctorName = locale === "ar" ? a.doctor.fullNameAr : a.doctor.fullNameEn;
              const clinicName = locale === "ar" ? a.department?.nameAr : a.department?.nameEn;
              return (
                <div key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <Avatar name={patientName} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/patients/${a.patient.id}`} className="block truncate font-semibold">
                      {patientName}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Stethoscope size={12} />
                        {doctorName}
                      </span>
                      {clinicName ? <span>· {clinicName}</span> : null}
                      {a.reason ? <span>· {a.reason}</span> : null}
                    </div>
                  </div>
                  <Badge tone={statusTone(a.status)}>{t(`status.${a.status}` as any)}</Badge>
                  <div className="w-28 text-end text-sm text-muted">
                    <div>{new Date(a.startsAt).toLocaleDateString()}</div>
                    <div className="font-medium text-ink">
                      {new Date(a.startsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>
                  <div className="flex min-w-28 flex-col gap-1">
                    {a.status === "BOOKED" && canManage ? (
                      <>
                        <Button variant="outline" className="w-full" onClick={() => act(`/appointments/${a.id}/arrive`)}>
                          {t("common.arrive")}
                        </Button>
                        <div className="flex gap-1">
                          <Button variant="ghost" className="flex-1 px-2" onClick={() => act(`/appointments/${a.id}/cancel`)}>
                            {t("common.cancel")}
                          </Button>
                          <Button variant="ghost" className="flex-1 px-2" onClick={() => act(`/appointments/${a.id}/no-show`)}>
                            {t("common.noShow")}
                          </Button>
                        </div>
                      </>
                    ) : a.encounter ? (
                      <Link href={`/encounters/${a.encounter.id}`} className="text-sm text-brand-700">
                        {t("encounter.title")}
                      </Link>
                    ) : a.status === "ARRIVED" && hasRole("DOCTOR") ? (
                      <Button
                        variant="outline"
                        onClick={async () => {
                          try {
                            const enc = await api<any>("/encounters", {
                              method: "POST",
                              body: JSON.stringify({
                                patientId: a.patientId,
                                departmentId: a.departmentId,
                                appointmentId: a.id,
                              }),
                            });
                            router.push(`/encounters/${enc.id}`);
                          } catch (err: any) {
                            setError(err.message);
                          }
                        }}
                      >
                        {t("common.open")}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
        </Card>
        <div className="flex items-center gap-2 text-sm">
          <Button variant="outline" disabled={page <= 1 || loading} onClick={() => load(page - 1)}>
            {t("common.prev")}
          </Button>
          <span>
            {page} / {pages}
          </span>
          <Button variant="outline" disabled={page >= pages || loading} onClick={() => load(page + 1)}>
            {t("common.next")}
          </Button>
        </div>
      </div>
    </div>
  );
}
