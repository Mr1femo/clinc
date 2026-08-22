"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, useRouter } from "@/i18n/routing";
import { api, downloadFile } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";
import { useChartResource } from "@/features/patients/chart-paging";

const clinicalTabs = [
  "allergies",
  "history",
  "diagnoses",
  "medications",
  "laboratory",
  "prescriptions",
  "nursing",
  "radiology",
  "referrals",
] as const;

const receptionTabs = ["overview", "visits", "conditions", "previousDoctor", "documents", "timeline"] as const;

const docCategories = ["ID", "MEDICAL_REPORT", "LABORATORY_RESULT", "RADIOLOGY", "PRESCRIPTION", "REFERRAL", "OTHER"] as const;

/** Legacy lab events were dual-written; collapse compatibility pairs in the UI only. */
const LAB_TIMELINE_LEGACY: Record<string, string> = {
  "lab.sample-collected": "laboratory.sample_collected",
  "lab.result-verified": "laboratory.result_verified",
};

function dedupeTimelineEvents(events: any[]) {
  const preferred = new Map<string, any>();
  for (const ev of events) {
    const canonical = LAB_TIMELINE_LEGACY[ev.eventType] ?? ev.eventType;
    const key = `${canonical}|${ev.payload?.orderId ?? ""}|${ev.payload?.labOrderId ?? ""}`;
    const existing = preferred.get(key);
    if (!existing) {
      preferred.set(key, ev);
      continue;
    }
    if (LAB_TIMELINE_LEGACY[existing.eventType] && !LAB_TIMELINE_LEGACY[ev.eventType]) {
      preferred.set(key, ev);
    }
  }
  return events.filter((ev) => {
    const canonical = LAB_TIMELINE_LEGACY[ev.eventType] ?? ev.eventType;
    const key = `${canonical}|${ev.payload?.orderId ?? ""}|${ev.payload?.labOrderId ?? ""}`;
    return preferred.get(key) === ev;
  });
}

function ageYears(dob: string) {
  const d = new Date(dob);
  const now = new Date();
  let n = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) n -= 1;
  return n;
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-[var(--muted)]">{text}</p>;
}

function ChartStatus({
  loading,
  error,
  empty,
  emptyText,
  onRetry,
  hasMore,
  onLoadMore,
  shown,
  total,
  synced,
  children,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
  emptyText: string;
  onRetry: () => void;
  hasMore: boolean;
  onLoadMore: () => void;
  shown: number;
  total: number;
  synced: boolean;
  children: ReactNode;
}) {
  const t = useTranslations();
  return (
    <div className="space-y-3">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <p>
            {t("patient.chartError")} {error}
          </p>
          <Button type="button" variant="outline" className="mt-2" onClick={onRetry} disabled={loading}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}
      {loading && empty ? <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p> : null}
      {!loading && !error && empty ? <Empty text={emptyText} /> : null}
      {children}
      {synced && total > 0 ? (
        <p className="text-xs text-[var(--muted)]">{t("patient.showingOf", { shown, total })}</p>
      ) : null}
      {(hasMore || !synced) && !error ? (
        <div className="flex justify-center">
          <Button type="button" variant="outline" onClick={onLoadMore} disabled={loading}>
            {loading ? t("common.loading") : t("common.loadMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export default function PatientChartPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p>…</p>}>
      <PatientChart params={params} />
    </Suspense>
  );
}

function PatientChart({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasRole, user } = useAuth();
  const [id, setId] = useState("");
  const [tab, setTab] = useState<string>("overview");
  const [patient, setPatient] = useState<any>(null);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelinePage, setTimelinePage] = useState(1);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const timelinePageSize = 50;
  const [doctors, setDoctors] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [allergy, setAllergy] = useState("");
  const [condition, setCondition] = useState("");
  const [med, setMed] = useState("");
  const [historyTitle, setHistoryTitle] = useState("");
  const [docCategory, setDocCategory] = useState<(typeof docCategories)[number]>("ID");
  const [uploading, setUploading] = useState(false);
  const [prevKind, setPrevKind] = useState<"INTERNAL" | "EXTERNAL">("EXTERNAL");
  const [prevForm, setPrevForm] = useState({
    internalDoctorId: "",
    name: "",
    specialty: "",
    clinicName: "",
    lastVisitOn: "",
    notes: "",
  });

  const clinicalUser = hasRole("DOCTOR", "NURSE", "CENTER_ADMIN", "SUPER_ADMIN", "MANAGER");
  const canManage = hasRole("RECEPTIONIST", "CENTER_ADMIN", "SUPER_ADMIN");
  const tabs = useMemo(
    () => (clinicalUser ? [...receptionTabs, ...clinicalTabs] : [...receptionTabs]),
    [clinicalUser],
  );

  const chartPageSize = 20;
  const appointmentsChart = useChartResource(id, "appointments", patient?.appointments, chartPageSize);
  const encountersChart = useChartResource(id, "encounters", patient?.encounters, chartPageSize);
  const ordersChart = useChartResource(id, "orders", patient?.clinicalOrders, chartPageSize);
  const labsChart = useChartResource(id, "lab-results", patient?.labResults, chartPageSize);
  const vitalsChart = useChartResource(id, "vitals", patient?.vitals, chartPageSize);

  useEffect(() => {
    params.then((p) => setId(p.id));
  }, [params]);

  useEffect(() => {
    if (searchParams.get("created")) setNotice(t("patient.createdSuccess"));
    if (searchParams.get("updated")) setNotice(t("patient.updatedSuccess"));
  }, [searchParams, t]);

  async function loadTimeline(page = 1, append = false) {
    if (!id) return;
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      const res = await api<any>(`/patients/${id}/timeline?page=${page}&pageSize=${timelinePageSize}`);
      const items = Array.isArray(res) ? res : res.items ?? [];
      const total = Array.isArray(res) ? items.length : Number(res.total ?? items.length);
      setTimelineTotal(total);
      setTimelinePage(page);
      setTimeline((prev) => dedupeTimelineEvents(append ? [...prev, ...items] : items));
    } catch (e: any) {
      setTimelineError(e?.message || t("common.error"));
      if (!append) {
        setTimeline([]);
        setTimelineTotal(0);
      }
    } finally {
      setTimelineLoading(false);
    }
  }

  async function load() {
    if (!id) return;
    setError("");
    setLoading(true);
    try {
      setPatient(await api(`/patients/${id}`));
      await loadTimeline(1, false);
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, [id]);

  useEffect(() => {
    if (!canManage) return;
    api<any[]>("/doctors")
      .then(setDoctors)
      .catch(() => setDoctors([]));
  }, [canManage]);

  useEffect(() => {
    if (!id || !patient) return;
    if (tab === "visits") {
      void appointmentsChart.ensureSynced();
      if (clinicalUser) {
        void encountersChart.ensureSynced();
        void vitalsChart.ensureSynced();
      }
    }
    if (tab === "diagnoses" && clinicalUser) void encountersChart.ensureSynced();
    if (tab === "laboratory" && clinicalUser) void labsChart.ensureSynced();
    if (
      clinicalUser &&
      (tab === "prescriptions" || tab === "nursing" || tab === "radiology" || tab === "referrals")
    ) {
      void ordersChart.ensureSynced();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync on tab change only
  }, [tab, id, patient?.id, clinicalUser]);

  if (loading && !patient) return <p>{t("common.loading")}</p>;
  if (error && !patient) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-red-700">{error}</p>
        <Button type="button" variant="outline" onClick={() => load()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }
  if (!patient) return <Empty text={t("common.empty")} />;

  const name = locale === "ar" ? patient.fullNameAr : patient.fullNameEn;
  const clinical = !["limited", "billing"].includes(patient.accessLevel);
  const activeAllergies = (patient.allergies ?? []).filter((a: any) => a.status !== "INACTIVE");
  const severe = activeAllergies.filter((a: any) => a.severity === "SEVERE");
  const reported = (patient.chronicConditions ?? []).filter((c: any) => c.source !== "CLINICAL");
  const clinicalConditions = (patient.chronicConditions ?? []).filter((c: any) => c.source === "CLINICAL");
  const pharmacyOrders = ordersChart.items.filter((o: any) => o.orderType === "PHARMACY");
  const nursingOrders = ordersChart.items.filter((o: any) => o.orderType === "NURSING");
  const radiologyOrders = ordersChart.items.filter((o: any) => o.orderType === "RADIOLOGY");
  const referralOrders = ordersChart.items.filter((o: any) => o.orderType === "REFERRAL");

  async function startEncounter() {
    const deptId =
      user?.homeClinic?.id ||
      (encountersChart.items?.[0] as any)?.departmentId ||
      patient.encounters?.[0]?.departmentId;
    if (!deptId) {
      setError(t("patient.noDepartment"));
      return;
    }
    try {
      const enc = await api<any>("/encounters", {
        method: "POST",
        body: JSON.stringify({ patientId: patient.id, departmentId: deptId, walkIn: true }),
      });
      router.push(`/encounters/${enc.id}`);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function addReportedCondition(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await api(`/patients/${id}/conditions`, {
      method: "POST",
      body: JSON.stringify({
        nameAr: condition,
        nameEn: condition,
        ...(hasRole("DOCTOR") ? {} : { source: "PATIENT_REPORTED" }),
      }),
    });
    setCondition("");
    load();
  }

  async function addPreviousDoctor(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body =
      prevKind === "INTERNAL"
        ? { kind: "INTERNAL", internalDoctorId: prevForm.internalDoctorId }
        : {
            kind: "EXTERNAL",
            name: prevForm.name,
            specialty: prevForm.specialty || undefined,
            clinicName: prevForm.clinicName || undefined,
            lastVisitOn: prevForm.lastVisitOn || undefined,
            notes: prevForm.notes || undefined,
          };
    await api(`/patients/${id}/previous-doctors`, { method: "POST", body: JSON.stringify(body) });
    setPrevForm({ internalDoctorId: "", name: "", specialty: "", clinicName: "", lastVisitOn: "", notes: "" });
    load();
  }

  async function uploadDocuments(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const files = Array.from((form.elements.namedItem("file") as HTMLInputElement).files ?? []);
    if (!files.length) return;
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const data = new FormData();
        data.append("file", file);
        data.append("title", file.name);
        data.append("category", docCategory);
        await api(`/patients/${id}/documents`, { method: "POST", body: data });
      }
      form.reset();
      setNotice(t("common.saved"));
      await load();
    } catch (err: any) {
      setError(err.message || t("common.error"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-xs text-[var(--muted)]">{patient.patientNumber ?? patient.mrn}</div>
          <h1 className="text-xl font-semibold">{name}</h1>
          {locale === "ar" && patient.fullNameEn && patient.fullNameEn !== patient.fullNameAr ? (
            <p className="text-sm text-[var(--muted)]">{patient.fullNameEn}</p>
          ) : null}
          <p className="text-sm text-[var(--muted)]">
            {ageYears(patient.dateOfBirth)} {t("patient.years")} · {t(`patient.${String(patient.gender).toLowerCase()}` as any)} · {patient.phone}
          </p>
          <Badge tone={statusTone(patient.status)}>{t(`status.${patient.status ?? "ACTIVE"}`)}</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <Link href={`/patients/${patient.id}/edit`}>
              <Button variant="outline">{t("common.edit")}</Button>
            </Link>
          ) : null}
          {canManage && patient.status !== "ARCHIVED" ? (
            <Button
              variant="outline"
              onClick={async () => {
                await api(`/patients/${id}/archive`, { method: "POST" });
                load();
              }}
            >
              {t("patient.archive")}
            </Button>
          ) : null}
          {canManage && patient.status === "ARCHIVED" ? (
            <Button
              variant="outline"
              onClick={async () => {
                await api(`/patients/${id}/restore`, { method: "POST" });
                load();
              }}
            >
              {t("patient.restore")}
            </Button>
          ) : null}
          {hasRole("DOCTOR") && patient.status !== "ARCHIVED" ? (
            <Button onClick={startEncounter}>{t("patient.startWalkIn")}</Button>
          ) : null}
        </div>
      </div>

      {severe.length || (clinicalUser && activeAllergies.length) ? (
        <Card className="border-red-200 bg-red-50 space-y-1">
          <h2 className="font-medium text-red-800">{t("patient.clinicalAlerts")}</h2>
          {activeAllergies.map((a: any) => (
            <div key={a.id} className="text-sm text-red-900">
              {t("patient.allergies")}: {a.substance} ({a.severity})
            </div>
          ))}
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-1 border-b border-[var(--line)] pb-2">
        {tabs.map((key) => (
          <button
            key={key}
            className={`px-3 py-1.5 text-sm rounded-md ${tab === key ? "bg-brand-50 text-brand-800" : "text-slate-600"}`}
            onClick={() => setTab(key)}
          >
            {t(`patient.${key}` as any)}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid md:grid-cols-2 gap-3">
          <Card className="space-y-2">
            <h3 className="font-medium">{t("patient.patientInfo")}</h3>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              <dt className="text-[var(--muted)]">{t("common.mrn")}</dt>
              <dd>{patient.patientNumber ?? patient.mrn}</dd>
              <dt className="text-[var(--muted)]">{t("patient.fullNameAr")}</dt>
              <dd>{patient.fullNameAr}</dd>
              <dt className="text-[var(--muted)]">{t("patient.fullNameEn")}</dt>
              <dd>{patient.fullNameEn}</dd>
              <dt className="text-[var(--muted)]">{t("patient.dob")}</dt>
              <dd>{String(patient.dateOfBirth).slice(0, 10)}</dd>
              <dt className="text-[var(--muted)]">{t("patient.primaryPhone")}</dt>
              <dd>{patient.phone}</dd>
              <dt className="text-[var(--muted)]">{t("patient.secondaryPhone")}</dt>
              <dd>{patient.secondaryPhone || "—"}</dd>
              <dt className="text-[var(--muted)]">{t("patient.addressAr")}</dt>
              <dd>{patient.addressAr || "—"}</dd>
            </dl>
          </Card>
          <Card className="space-y-2">
            <h3 className="font-medium">{t("patient.companion")}</h3>
            {(patient.emergencyContacts ?? []).length ? (
              (patient.emergencyContacts ?? []).map((c: any) => (
                <div key={c.id} className="text-sm">
                  {c.name} · {c.phone} · {c.relationship} ·{" "}
                  {t(
                    (
                      {
                        COMPANION: "patient.contactCompanion",
                        EMERGENCY: "patient.contactEmergency",
                        FAMILY: "patient.contactFamily",
                        OTHER: "patient.other",
                      } as Record<string, string>
                    )[c.contactType || "COMPANION"] as any,
                  )}
                </div>
              ))
            ) : (
              <Empty text={t("common.empty")} />
            )}
          </Card>
          <Card className="space-y-2">
            <h3 className="font-medium">{t("patient.reportedConditions")}</h3>
            <p className="text-xs text-[var(--muted)]">{t("patient.reportedHint")}</p>
            {reported.length ? (
              reported.map((c: any) => (
                <div key={c.id} className="flex items-center justify-between text-sm">
                  <span>{locale === "ar" ? c.nameAr : c.nameEn}</span>
                  <Badge tone="info">{t("patient.patientReported")}</Badge>
                </div>
              ))
            ) : (
              <Empty text={t("patient.noConditions")} />
            )}
          </Card>
          <Card className="space-y-2">
            <h3 className="font-medium">{t("patient.clinicalInfo")}</h3>
            {clinicalUser ? (
              <>
                {activeAllergies.map((a: any) => (
                  <div key={a.id} className="text-sm">{t("patient.allergies")}: {a.substance}</div>
                ))}
                {clinicalConditions.map((c: any) => (
                  <div key={c.id} className="text-sm">{locale === "ar" ? c.nameAr : c.nameEn}</div>
                ))}
                {!activeAllergies.length && !clinicalConditions.length ? <Empty text={t("common.empty")} /> : null}
              </>
            ) : (
              <p className="text-sm text-[var(--muted)]">{t("patient.restrictedClinical")}</p>
            )}
          </Card>
        </div>
      )}

      {tab === "conditions" && (
        <Card className="space-y-3">
          <p className="text-xs text-[var(--muted)]">{t("patient.reportedHint")}</p>
          {(patient.chronicConditions ?? []).map((c: any) => (
            <div key={c.id} className="flex items-center justify-between text-sm py-1 border-b border-[var(--line)]">
              <span>{locale === "ar" ? c.nameAr : c.nameEn}</span>
              <Badge tone={c.source === "CLINICAL" ? "warn" : "info"}>
                {c.source === "CLINICAL" ? t("patient.clinicalCondition") : t("patient.patientReported")}
              </Badge>
            </div>
          ))}
          {!patient.chronicConditions?.length ? <Empty text={t("patient.noConditions")} /> : null}
          {canManage || hasRole("DOCTOR") ? (
            <form className="mt-2 flex flex-col gap-2 sm:flex-row" onSubmit={addReportedCondition}>
              <Input value={condition} onChange={(e) => setCondition(e.target.value)} required placeholder={t("patient.conditionNameAr")} />
              <Button type="submit">{t("common.add")}</Button>
            </form>
          ) : null}
        </Card>
      )}

      {tab === "previousDoctor" && (
        <Card className="space-y-3">
          {(patient.previousDoctors ?? []).map((d: any) => (
            <div key={d.id} className="text-sm py-2 border-b border-[var(--line)] space-y-1">
              <div className="font-medium">{d.internalDoctor ? (locale === "ar" ? d.internalDoctor.fullNameAr : d.internalDoctor.fullNameEn) : d.name}</div>
              <div className="text-[var(--muted)]">
                {d.kind === "INTERNAL" ? t("patient.internalDoctor") : t("patient.externalDoctor")}
                {d.specialty ? ` · ${d.specialty}` : ""}
                {d.clinicName ? ` · ${d.clinicName}` : ""}
                {d.lastVisitOn ? ` · ${String(d.lastVisitOn).slice(0, 10)}` : ""}
              </div>
              {d.notes ? <div>{d.notes}</div> : null}
            </div>
          ))}
          {!patient.previousDoctors?.length ? <Empty text={t("patient.noPreviousDoctor")} /> : null}
          {canManage ? (
            <form className="grid md:grid-cols-2 gap-3" onSubmit={addPreviousDoctor}>
              <Field label={t("patient.doctorKind")}>
                <Select value={prevKind} onChange={(e) => setPrevKind(e.target.value as "INTERNAL" | "EXTERNAL")}>
                  <option value="INTERNAL">{t("patient.internalDoctor")}</option>
                  <option value="EXTERNAL">{t("patient.externalDoctor")}</option>
                </Select>
              </Field>
              {prevKind === "INTERNAL" ? (
                <Field label={t("patient.internalDoctor")} required>
                  <Select
                    value={prevForm.internalDoctorId}
                    onChange={(e) => setPrevForm((f) => ({ ...f, internalDoctorId: e.target.value }))}
                    required
                  >
                    <option value="">{t("common.select")}</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {locale === "ar" ? d.fullNameAr : d.fullNameEn}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <>
                  <Field label={t("patient.doctorName")} required>
                    <Input value={prevForm.name} onChange={(e) => setPrevForm((f) => ({ ...f, name: e.target.value }))} required />
                  </Field>
                  <Field label={t("patient.specialty")}>
                    <Input value={prevForm.specialty} onChange={(e) => setPrevForm((f) => ({ ...f, specialty: e.target.value }))} />
                  </Field>
                  <Field label={t("patient.clinicName")}>
                    <Input value={prevForm.clinicName} onChange={(e) => setPrevForm((f) => ({ ...f, clinicName: e.target.value }))} />
                  </Field>
                  <Field label={t("patient.lastVisitOn")}>
                    <Input type="date" value={prevForm.lastVisitOn} onChange={(e) => setPrevForm((f) => ({ ...f, lastVisitOn: e.target.value }))} />
                  </Field>
                  <Field label={t("patient.notes")}>
                    <Input value={prevForm.notes} onChange={(e) => setPrevForm((f) => ({ ...f, notes: e.target.value }))} />
                  </Field>
                </>
              )}
              <div className="md:col-span-2">
                <Button type="submit">{t("common.add")}</Button>
              </div>
            </form>
          ) : null}
        </Card>
      )}

      {tab === "visits" && (
        <div className="space-y-3">
          <Card className="space-y-2">
            <h3 className="font-medium">{t("nav.appointments")}</h3>
            <ChartStatus
              loading={appointmentsChart.loading}
              error={appointmentsChart.error}
              empty={!appointmentsChart.items.length}
              emptyText={t("common.empty")}
              onRetry={appointmentsChart.retry}
              hasMore={appointmentsChart.hasMore}
              onLoadMore={appointmentsChart.loadMore}
              shown={appointmentsChart.items.length}
              total={appointmentsChart.total}
              synced={appointmentsChart.synced}
            >
              {appointmentsChart.items.map((a: any) => (
                <div key={a.id} className="flex flex-wrap justify-between gap-2 py-2 border-b border-[var(--line)] text-sm">
                  <span>
                    {new Date(a.startsAt).toLocaleString()} · {locale === "ar" ? a.doctor?.fullNameAr : a.doctor?.fullNameEn} ·{" "}
                    {locale === "ar" ? a.department?.nameAr : a.department?.nameEn}
                  </span>
                  <Badge tone={statusTone(a.status)}>{t(`status.${a.status}`)}</Badge>
                </div>
              ))}
            </ChartStatus>
          </Card>
          {clinical ? (
            <Card>
              <h3 className="font-medium mb-2">{t("encounter.title")}</h3>
              <ChartStatus
                loading={encountersChart.loading}
                error={encountersChart.error}
                empty={!encountersChart.items.length}
                emptyText={t("common.empty")}
                onRetry={encountersChart.retry}
                hasMore={encountersChart.hasMore}
                onLoadMore={encountersChart.loadMore}
                shown={encountersChart.items.length}
                total={encountersChart.total}
                synced={encountersChart.synced}
              >
                {encountersChart.items.map((e: any) => (
                  <div key={e.id} className="py-2 border-b border-[var(--line)] flex justify-between">
                    <Link href={`/encounters/${e.id}`} className="text-brand-700 text-sm">
                      {new Date(e.startedAt).toLocaleString()}
                    </Link>
                    <Badge tone={statusTone(e.status)}>{t(`status.${e.status}`)}</Badge>
                  </div>
                ))}
              </ChartStatus>
            </Card>
          ) : null}
          {clinical ? (
            <Card>
              <h3 className="font-medium mb-2">{t("patient.vitals")}</h3>
              <ChartStatus
                loading={vitalsChart.loading}
                error={vitalsChart.error}
                empty={!vitalsChart.items.length}
                emptyText={t("common.empty")}
                onRetry={vitalsChart.retry}
                hasMore={vitalsChart.hasMore}
                onLoadMore={vitalsChart.loadMore}
                shown={vitalsChart.items.length}
                total={vitalsChart.total}
                synced={vitalsChart.synced}
              >
                {vitalsChart.items.map((v: any) => (
                  <div key={v.id} className="py-2 border-b border-[var(--line)] text-sm">
                    {new Date(v.recordedAt).toLocaleString()}
                    {v.systolic != null ? ` · BP ${v.systolic}/${v.diastolic}` : ""}
                    {v.heartRate != null ? ` · HR ${v.heartRate}` : ""}
                    {v.temperature != null ? ` · Temp ${v.temperature}` : ""}
                    {v.spo2 != null ? ` · SpO2 ${v.spo2}` : ""}
                  </div>
                ))}
              </ChartStatus>
            </Card>
          ) : null}
        </div>
      )}

      {tab === "allergies" && clinical && (
        <Card>
          {(patient.allergies ?? []).map((a: any) => (
            <div key={a.id} className="text-sm py-1 flex justify-between">
              <span>
                {a.substance} · {a.severity} · {a.status}
              </span>
              {hasRole("DOCTOR", "NURSE") && a.status !== "INACTIVE" ? (
                <Button
                  variant="ghost"
                  onClick={async () => {
                    await api(`/patients/${id}/allergies/${a.id}/deactivate`, { method: "POST" });
                    load();
                  }}
                >
                  {t("patient.deactivate")}
                </Button>
              ) : null}
            </div>
          ))}
          {hasRole("DOCTOR") ? (
            <form
              className="mt-2 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                await api(`/patients/${id}/allergies`, {
                  method: "POST",
                  body: JSON.stringify({ substance: allergy, severity: "UNKNOWN" }),
                });
                setAllergy("");
                load();
              }}
            >
              <Input value={allergy} onChange={(e) => setAllergy(e.target.value)} required />
              <Button type="submit">{t("common.add")}</Button>
            </form>
          ) : null}
        </Card>
      )}

      {tab === "history" && clinical && (
        <Card className="space-y-2">
          {(patient.medicalHistory ?? []).map((h: any) => (
            <div key={h.id} className="text-sm py-1 border-b border-[var(--line)]">
              {h.category} · {locale === "ar" ? h.titleAr : h.titleEn}
            </div>
          ))}
          {hasRole("DOCTOR") ? (
            <form
              className="mt-2 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                await api(`/patients/${id}/history`, {
                  method: "POST",
                  body: JSON.stringify({
                    category: "OTHER",
                    titleAr: historyTitle,
                    titleEn: historyTitle,
                  }),
                });
                setHistoryTitle("");
                load();
              }}
            >
              <Input value={historyTitle} onChange={(e) => setHistoryTitle(e.target.value)} placeholder={t("patient.history")} required />
              <Button type="submit">{t("common.add")}</Button>
            </form>
          ) : null}
        </Card>
      )}

      {tab === "diagnoses" && clinical && (
        <Card>
          <ChartStatus
            loading={encountersChart.loading}
            error={encountersChart.error}
            empty={!encountersChart.items.some((e: any) => e.diagnoses?.length)}
            emptyText={t("common.empty")}
            onRetry={encountersChart.retry}
            hasMore={encountersChart.hasMore}
            onLoadMore={encountersChart.loadMore}
            shown={encountersChart.items.length}
            total={encountersChart.total}
            synced={encountersChart.synced}
          >
            {encountersChart.items.flatMap((e: any) => e.diagnoses ?? []).map((d: any) => (
              <div key={d.id} className="text-sm py-1">
                {d.icd10} · {locale === "ar" ? d.nameAr : d.nameEn}
              </div>
            ))}
          </ChartStatus>
        </Card>
      )}

      {tab === "medications" && clinical && (
        <Card>
          {(patient.currentMeds ?? []).map((m: any) => (
            <div key={m.id} className="text-sm py-1">{m.name} · {m.dosage} · {m.frequency}</div>
          ))}
          {hasRole("DOCTOR") ? (
            <form
              className="mt-2 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                await api(`/patients/${id}/medications`, { method: "POST", body: JSON.stringify({ name: med }) });
                setMed("");
                load();
              }}
            >
              <Input value={med} onChange={(e) => setMed(e.target.value)} required />
              <Button type="submit">{t("common.add")}</Button>
            </form>
          ) : null}
        </Card>
      )}

      {tab === "laboratory" && clinical && (
        <Card>
          <ChartStatus
            loading={labsChart.loading}
            error={labsChart.error}
            empty={!labsChart.items.length}
            emptyText={t("common.empty")}
            onRetry={labsChart.retry}
            hasMore={labsChart.hasMore}
            onLoadMore={labsChart.loadMore}
            shown={labsChart.items.length}
            total={labsChart.total}
            synced={labsChart.synced}
          >
            {labsChart.items.map((r: any) => (
              <div key={r.id} className="py-2 border-b border-[var(--line)]">
                <div className="text-sm font-medium">
                  v{r.version} {r.verifiedAt ? t("common.verified") : ""}
                </div>
                {(r.items ?? []).map((i: any) => (
                  <div key={i.id} className="text-sm">
                    {i.name}: {i.value} {i.unit} ({i.flag})
                  </div>
                ))}
              </div>
            ))}
          </ChartStatus>
        </Card>
      )}

      {tab === "prescriptions" && clinical && (
        <Card>
          <ChartStatus
            loading={ordersChart.loading}
            error={ordersChart.error}
            empty={!pharmacyOrders.length}
            emptyText={t("common.empty")}
            onRetry={ordersChart.retry}
            hasMore={ordersChart.hasMore}
            onLoadMore={ordersChart.loadMore}
            shown={ordersChart.items.length}
            total={ordersChart.total}
            synced={ordersChart.synced}
          >
            {pharmacyOrders.map((o: any) => (
              <div key={o.id} className="py-2 text-sm">
                {o.orderNumber} · {(o.items ?? []).map((i: any) => i.nameEn).join(", ")}
              </div>
            ))}
          </ChartStatus>
        </Card>
      )}

      {tab === "nursing" && clinical && (
        <Card>
          <ChartStatus
            loading={ordersChart.loading}
            error={ordersChart.error}
            empty={!nursingOrders.length}
            emptyText={t("common.empty")}
            onRetry={ordersChart.retry}
            hasMore={ordersChart.hasMore}
            onLoadMore={ordersChart.loadMore}
            shown={ordersChart.items.length}
            total={ordersChart.total}
            synced={ordersChart.synced}
          >
            {nursingOrders.map((o: any) => (
              <div key={o.id} className="py-2 text-sm">
                {o.orderNumber} · {(o.items ?? []).map((i: any) => i.nameEn).join(", ")}
              </div>
            ))}
          </ChartStatus>
        </Card>
      )}

      {tab === "radiology" && clinical && (
        <Card>
          <ChartStatus
            loading={ordersChart.loading}
            error={ordersChart.error}
            empty={!radiologyOrders.length}
            emptyText={t("common.empty")}
            onRetry={ordersChart.retry}
            hasMore={ordersChart.hasMore}
            onLoadMore={ordersChart.loadMore}
            shown={ordersChart.items.length}
            total={ordersChart.total}
            synced={ordersChart.synced}
          >
            {radiologyOrders.map((o: any) => (
              <div key={o.id} className="py-2 text-sm">
                {o.orderNumber} · {(o.items ?? []).map((i: any) => i.nameEn).join(", ")}
              </div>
            ))}
          </ChartStatus>
        </Card>
      )}

      {tab === "referrals" && clinical && (
        <Card>
          <ChartStatus
            loading={ordersChart.loading}
            error={ordersChart.error}
            empty={!referralOrders.length}
            emptyText={t("common.empty")}
            onRetry={ordersChart.retry}
            hasMore={ordersChart.hasMore}
            onLoadMore={ordersChart.loadMore}
            shown={ordersChart.items.length}
            total={ordersChart.total}
            synced={ordersChart.synced}
          >
            {referralOrders.map((o: any) => {
              const ref = o.referralOrder;
              const destination =
                ref?.destinationKind === "INTERNAL_DOCTOR"
                  ? locale === "ar"
                    ? ref?.targetDoctor?.fullNameAr
                    : ref?.targetDoctor?.fullNameEn
                  : ref?.destinationKind === "INTERNAL_DEPARTMENT"
                    ? locale === "ar"
                      ? ref?.targetDepartment?.nameAr
                      : ref?.targetDepartment?.nameEn
                    : [ref?.externalName, ref?.externalFacility].filter(Boolean).join(" · ") ||
                      t("encounter.referralExternal");
              const doctor = locale === "ar" ? o.orderingDoctor?.fullNameAr : o.orderingDoctor?.fullNameEn;
              const service =
                ref?.requestedService ||
                (o.items ?? []).map((i: any) => (locale === "ar" ? i.nameAr : i.nameEn)).join(", ");
              return (
                <div key={o.id} className="py-2 border-b border-[var(--line)] text-sm space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{o.orderNumber}</span>
                    <Badge tone={statusTone(ref?.substate || o.status)}>{ref?.substate || o.status}</Badge>
                  </div>
                  <div className="text-[var(--muted)]">
                    {t("patient.referralDestination")}: {destination || "—"}
                  </div>
                  <div className="text-[var(--muted)]">
                    {t("patient.referralDoctor")}: {doctor || "—"}
                  </div>
                  <div className="text-[var(--muted)]">
                    {t("patient.referralService")}: {service || "—"}
                  </div>
                  <div className="text-[var(--muted)]">
                    {t("common.priority")}: {o.priority} · {o.createdAt ? new Date(o.createdAt).toLocaleString() : "—"}
                  </div>
                </div>
              );
            })}
          </ChartStatus>
        </Card>
      )}

      {tab === "documents" && (
        <Card className="space-y-3">
          <p className="text-sm text-[var(--muted)]">{t("patient.documentsHint")}</p>
          {(patient.documents ?? []).map((d: any) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm py-1 border-b border-[var(--line)]">
              <span>
                {d.title} · {t(`patient.doc${d.category}` as any)}
              </span>
              <Button variant="outline" onClick={() => downloadFile(`/patients/${id}/documents/${d.id}/file`, d.title)}>
                {t("patient.download")}
              </Button>
            </div>
          ))}
          {!patient.documents?.length ? <Empty text={t("patient.noDocuments")} /> : null}
          {canManage || hasRole("DOCTOR", "NURSE") ? (
            <form className="grid gap-2 md:grid-cols-[1fr_2fr_auto]" onSubmit={uploadDocuments}>
              <Select value={docCategory} onChange={(e) => setDocCategory(e.target.value as (typeof docCategories)[number])}>
                {docCategories.map((c) => (
                  <option key={c} value={c}>
                    {t(`patient.doc${c}` as any)}
                  </option>
                ))}
              </Select>
              <Input name="file" type="file" accept=".pdf,image/jpeg,image/png,image/webp" multiple required />
              <Button type="submit" disabled={uploading}>{uploading ? t("common.saving") : t("patient.upload")}</Button>
            </form>
          ) : null}
        </Card>
      )}

      {tab === "timeline" && (
        <Card>
          <ChartStatus
            loading={timelineLoading}
            error={timelineError}
            empty={!timeline.length}
            emptyText={t("patient.noTimeline")}
            onRetry={() => loadTimeline(1, false)}
            hasMore={timeline.length < timelineTotal}
            onLoadMore={() => loadTimeline(timelinePage + 1, true)}
            shown={timeline.length}
            total={timelineTotal}
            synced={timelineTotal > 0 || (!timelineLoading && !timelineError)}
          >
            {timeline.length ? (
              <ol className="relative border-s border-[var(--line)] ms-3 space-y-4">
                {timeline.map((ev) => (
                  <li key={ev.id} className="ms-4">
                    <div className="absolute -start-1.5 mt-1.5 h-3 w-3 rounded-full bg-brand-600" />
                    <div className="text-xs text-[var(--muted)]">{new Date(ev.occurredAt).toLocaleString()}</div>
                    <div className="text-sm">{locale === "ar" ? ev.titleAr : ev.titleEn}</div>
                  </li>
                ))}
              </ol>
            ) : null}
          </ChartStatus>
        </Card>
      )}
    </div>
  );
}
