"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link } from "@/i18n/routing";
import { api } from "@/lib/api";
import { Avatar, Badge, Button, Card, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";

function age(dob: string) {
  const d = new Date(dob);
  const now = new Date();
  let n = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) n -= 1;
  return n;
}

export default function PatientsRoute() {
  return (
    <Suspense fallback={<p>…</p>}>
      <PatientsPage />
    </Suspense>
  );
}

function PatientsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { hasRole } = useAuth();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [status, setStatus] = useState("ACTIVE");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<{ items: any[]; total: number; page: number; pageSize: number }>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 20,
  });

  async function load(nextPage = page, query = q, nextStatus = status) {
    const params = new URLSearchParams({
      page: String(nextPage),
      pageSize: "20",
      sort: "createdAt",
      order: "desc",
      status: nextStatus,
    });
    if (query) params.set("q", query);
    setLoading(true);
    setError("");
    try {
      setData(await api(`/patients?${params}`));
      setPage(nextPage);
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const fromHeader = searchParams.get("q") ?? "";
    setQ(fromHeader);
    load(1, fromHeader, status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">{t("nav.patients")}</h1>
        {hasRole("RECEPTIONIST", "CENTER_ADMIN", "SUPER_ADMIN") ? (
          <Link href="/patients/new" className="text-sm text-brand-700">
            {t("patient.new")}
          </Link>
        ) : null}
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          load(1, q, status);
        }}
      >
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            load(1, q, e.target.value);
          }}
        >
          <option value="ACTIVE">{t("status.ACTIVE")}</option>
          <option value="INACTIVE">{t("status.INACTIVE")}</option>
          <option value="ARCHIVED">{t("status.ARCHIVED")}</option>
        </Select>
        <Button type="submit">{t("common.search")}</Button>
      </form>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <Card className="overflow-x-auto p-0">
        {loading ? (
          <p className="p-5 text-sm text-[var(--muted)]">{t("common.loading")}</p>
        ) : !data.items.length ? (
          <p className="p-5 text-sm text-[var(--muted)]">{t("common.empty")}</p>
        ) : (
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="bg-slate-50/80 text-start text-muted">
                <th className="px-5 py-3 font-medium">{t("common.mrn")}</th>
                <th className="font-medium">{t("common.name")}</th>
                <th className="font-medium">{t("patient.gender")}</th>
                <th className="font-medium">{t("patient.age")}</th>
                <th className="font-medium">{t("common.phone")}</th>
                <th className="font-medium">{t("common.status")}</th>
                <th className="font-medium">{t("patient.created")}</th>
                <th className="pe-5 font-medium">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => {
                const name = locale === "ar" ? p.fullNameAr : p.fullNameEn;
                return (
                  <tr key={p.id} className="border-t border-line">
                    <td className="px-5 py-3 text-muted">{p.patientNumber ?? p.mrn}</td>
                    <td>
                      <Link className="flex items-center gap-2 font-medium" href={`/patients/${p.id}`}>
                        <Avatar name={name} size="sm" />
                        {name}
                      </Link>
                    </td>
                    <td>{t(`patient.${String(p.gender).toLowerCase()}` as any)}</td>
                    <td>{age(p.dateOfBirth)}</td>
                    <td>{p.phone}</td>
                    <td>
                      <Badge tone={statusTone(p.status)}>{t(`status.${p.status}`)}</Badge>
                    </td>
                    <td className="text-muted">{new Date(p.createdAt).toLocaleDateString()}</td>
                    <td className="space-x-2 pe-5 rtl:space-x-reverse">
                      <Link className="text-brand-600" href={`/patients/${p.id}`}>
                        {t("common.open")}
                      </Link>
                      {hasRole("RECEPTIONIST", "CENTER_ADMIN", "SUPER_ADMIN") ? (
                        <Link className="text-brand-600" href={`/patients/${p.id}/edit`}>
                          {t("common.edit")}
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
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
  );
}
