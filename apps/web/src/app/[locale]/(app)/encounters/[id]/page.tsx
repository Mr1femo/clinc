"use client";

import { FormEvent, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";

const NOTE_SECTIONS = ["OTHER", "SUBJECTIVE", "OBJECTIVE", "ASSESSMENT", "PLAN"] as const;

function ageYears(dob?: string) {
  if (!dob) return null;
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

/** Legacy lab events were dual-written; collapse compatibility pairs in the UI only. */
const LAB_TIMELINE_LEGACY: Record<string, string> = {
  "lab.sample-collected": "laboratory.sample_collected",
  "lab.result-verified": "laboratory.result_verified",
};

function dedupeLabTimeline(events: any[]) {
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

function numOrUndef(value: string) {
  if (value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export default function EncounterPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations();
  const locale = useLocale();
  const { hasRole, user } = useAuth();
  const [id, setId] = useState("");
  const [enc, setEnc] = useState<any>(null);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [labCatalog, setLabCatalog] = useState<any[]>([]);
  const [labSearch, setLabSearch] = useState("");
  const [labSelected, setLabSelected] = useState<string[]>([]);
  const [labPriority, setLabPriority] = useState("ROUTINE");
  const [labNotes, setLabNotes] = useState("");
  const [pharmacyCatalog, setPharmacyCatalog] = useState<any[]>([]);
  const [pharmacySearch, setPharmacySearch] = useState("");
  const [pharmacyLines, setPharmacyLines] = useState<any[]>([]);
  const [pharmacyPriority, setPharmacyPriority] = useState("ROUTINE");
  const [pharmacyNotes, setPharmacyNotes] = useState("");
  const [nursingCatalog, setNursingCatalog] = useState<any[]>([]);
  const [nursingSearch, setNursingSearch] = useState("");
  const [nursingLines, setNursingLines] = useState<any[]>([]);
  const [nursingPriority, setNursingPriority] = useState("ROUTINE");
  const [nursingNotes, setNursingNotes] = useState("");
  const [radiologyCatalog, setRadiologyCatalog] = useState<any[]>([]);
  const [radiologySearch, setRadiologySearch] = useState("");
  const [radiologyLines, setRadiologyLines] = useState<any[]>([]);
  const [radiologyPriority, setRadiologyPriority] = useState("ROUTINE");
  const [radiologyNotes, setRadiologyNotes] = useState("");
  const [doctors, setDoctors] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [referral, setReferral] = useState({
    destinationKind: "INTERNAL_DOCTOR",
    targetDoctorId: "",
    targetDepartmentId: "",
    externalName: "",
    externalSpecialty: "",
    externalFacility: "",
    reason: "",
    clinicalSummary: "",
    requestedService: "",
    priority: "ROUTINE",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [symptom, setSymptom] = useState("");
  const [note, setNote] = useState("");
  const [noteSection, setNoteSection] = useState<(typeof NOTE_SECTIONS)[number]>("OTHER");
  const [editingNoteId, setEditingNoteId] = useState("");
  const [editingNoteBody, setEditingNoteBody] = useState("");
  const [dx, setDx] = useState({ nameAr: "", nameEn: "", icd10: "", isPrimary: false });
  const [plan, setPlan] = useState("");
  const [followUpOn, setFollowUpOn] = useState("");
  const [otherItem, setOtherItem] = useState({
    nameAr: "",
    nameEn: "",
    quantity: "1",
    instructions: "",
    notes: "",
    priority: "ROUTINE",
  });
  const [vitals, setVitals] = useState({
    systolic: "",
    diastolic: "",
    heartRate: "",
    respiratoryRate: "",
    temperature: "",
    spo2: "",
    glucose: "",
    weightKg: "",
    heightCm: "",
  });

  const clinicalRole = hasRole("DOCTOR", "NURSE", "SUPER_ADMIN");

  useEffect(() => {
    params.then((p) => setId(p.id));
  }, [params]);

  async function load(opts?: { silent?: boolean }) {
    if (!id) return;
    if (!opts?.silent) setLoading(true);
    setError("");
    try {
      const row = await api<any>(`/encounters/${id}`);
      setEnc(row);
      setChiefComplaint(row.chiefComplaint ?? "");
      if (hasRole("DOCTOR")) {
        api<any[]>("/laboratory/catalog").then(setLabCatalog).catch(() => setLabCatalog([]));
        api<any[]>("/pharmacy/catalog").then(setPharmacyCatalog).catch(() => setPharmacyCatalog([]));
        api<any[]>("/nursing/catalog").then(setNursingCatalog).catch(() => setNursingCatalog([]));
        api<any[]>("/radiology/catalog").then(setRadiologyCatalog).catch(() => setRadiologyCatalog([]));
        api<any[]>("/doctors").then(setDoctors).catch(() => setDoctors([]));
        api<any[]>("/departments").then(setDepartments).catch(() => setDepartments([]));
      }
      if (clinicalRole && row.patientId) {
        const events = await api<any[]>(`/patients/${row.patientId}/timeline?encounterId=${id}`).catch(() => []);
        setTimeline(dedupeLabTimeline(events));
      } else {
        setTimeline([]);
      }
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [id]);

  async function run(key: string, fn: () => Promise<void>, success?: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await fn();
      if (success) setNotice(success);
      await load({ silent: true });
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setBusy("");
    }
  }

  if (loading && !enc) return <p>{t("common.loading")}</p>;
  if (error && !enc) return <p className="text-sm text-red-700">{error}</p>;
  if (!enc) return <Empty text={t("common.empty")} />;

  const patient = enc.patient ?? {};
  const patientName = locale === "ar" ? patient.fullNameAr : patient.fullNameEn;
  const open = enc.status === "IN_PROGRESS" || enc.status === "OPEN";
  const walkIn = enc.walkIn || !enc.appointmentId;
  const treating = user?.id && enc.doctorId === user.id;
  const canWrite = hasRole("DOCTOR") && treating && open && patient.status !== "ARCHIVED";
  const clinical = Array.isArray(enc.notes);
  const age = ageYears(patient.dateOfBirth);
  const genderKey = `patient.${String(patient.gender ?? "unknown").toLowerCase()}`;
  const allergies = (patient.allergies ?? []).filter((a: any) => a.status !== "INACTIVE");
  const reported = (patient.chronicConditions ?? []).filter((c: any) => c.source !== "CLINICAL");
  const clinicName = locale === "ar" ? enc.department?.nameAr : enc.department?.nameEn;
  const treatingName = locale === "ar" ? enc.doctor?.fullNameAr : enc.doctor?.fullNameEn;
  const bookedName = enc.appointment?.doctor
    ? locale === "ar"
      ? enc.appointment.doctor.fullNameAr
      : enc.appointment.doctor.fullNameEn
    : null;

  return (
    <div className="space-y-4">
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      {!open ? (
        <Card className={enc.status === "CANCELLED" ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-slate-50"}>
          <p className="text-sm font-medium">
            {enc.status === "CANCELLED" ? t("encounter.cancelledBanner") : t("encounter.closedBanner")}
          </p>
        </Card>
      ) : null}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link href={`/patients/${patient.id}`} className="text-xs text-[var(--muted)] hover:text-brand-700">
            {patient.patientNumber ?? patient.mrn}
          </Link>
          <h1 className="text-xl font-semibold">{patientName}</h1>
          {locale === "ar" && patient.fullNameEn && patient.fullNameEn !== patient.fullNameAr ? (
            <p className="text-sm text-[var(--muted)]">{patient.fullNameEn}</p>
          ) : null}
          <p className="text-sm text-[var(--muted)]">
            {age != null ? `${age} ${t("patient.years")}` : ""}
            {patient.gender ? ` · ${t(genderKey as any)}` : ""}
            {patient.phone ? ` · ${patient.phone}` : ""}
            {clinicName ? ` · ${clinicName}` : ""}
          </p>
          <p className="text-sm text-[var(--muted)]">
            {t("encounter.coveringDoctor")}: {treatingName}
          </p>
          <div className="flex flex-wrap gap-2 mt-2">
            <Badge tone={statusTone(enc.status)}>{t(`status.${enc.status}`)}</Badge>
            <Badge tone={walkIn ? "warn" : "info"}>{walkIn ? t("encounter.walkIn") : t("encounter.appointmentVisit")}</Badge>
          </div>
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!!busy}
              onClick={() => run("close", async () => {
                await api(`/encounters/${id}/close`, { method: "POST" });
              })}
            >
              {busy === "close" ? t("common.saving") : t("encounter.close")}
            </Button>
            <Button
              variant="ghost"
              disabled={!!busy}
              onClick={() => run("cancel", async () => {
                await api(`/encounters/${id}/cancel`, { method: "POST" });
              })}
            >
              {t("encounter.cancelVisit")}
            </Button>
          </div>
        ) : null}
      </div>

      {clinical ? (
        <Card className={allergies.some((a: any) => a.severity === "SEVERE") ? "border-red-200 bg-red-50 space-y-1" : "space-y-1"}>
          <h2 className="font-medium">{t("encounter.clinicalAlerts")}</h2>
          {allergies.length === 0 && reported.length === 0 ? <Empty text={t("encounter.noAlerts")} /> : null}
          {allergies.map((a: any) => (
            <div key={a.id} className="text-sm text-red-900">
              {t("patient.allergies")}: {a.substance} ({a.severity})
            </div>
          ))}
          {reported.map((c: any) => (
            <div key={c.id} className="text-sm">
              {t("patient.conditions")}: {locale === "ar" ? c.nameAr : c.nameEn}
            </div>
          ))}
        </Card>
      ) : (
        <Card>
          <p className="text-sm text-[var(--muted)]">{t("encounter.clinicalRedacted")}</p>
        </Card>
      )}

      <Card className="space-y-2">
        <h2 className="font-medium">{t("encounter.currentVisit")}</h2>
        <p className="text-sm">
          {t("encounter.appointmentAt")}:{" "}
          {enc.appointment?.startsAt ? new Date(enc.appointment.startsAt).toLocaleString(locale === "ar" ? "ar" : "en") : "—"}
        </p>
        <p className="text-sm">
          {t("common.reason")}: {enc.appointment?.reason || "—"}
        </p>
        <p className="text-sm">
          {t("encounter.bookedDoctor")}: {bookedName || "—"}
        </p>
        <p className="text-sm">
          {t("encounter.coveringDoctor")}: {treatingName}
        </p>
        {canWrite ? (
          <form
            className="space-y-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              run("chief", async () => {
                await api(`/encounters/${id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ chiefComplaint }),
                });
              }, t("common.saved"));
            }}
          >
            <Field label={t("encounter.chiefComplaint")}>
              <Input value={chiefComplaint} onChange={(e) => setChiefComplaint(e.target.value)} />
            </Field>
            <Button type="submit" disabled={busy === "chief"}>
              {busy === "chief" ? t("common.saving") : t("common.save")}
            </Button>
          </form>
        ) : (
          <p className="text-sm">
            {t("encounter.chiefComplaint")}: {enc.chiefComplaint || "—"}
          </p>
        )}
      </Card>

      {clinical ? (
        <>
          <Card>
            <h2 className="font-medium mb-2">{t("encounter.symptoms")}</h2>
            {(enc.symptoms ?? []).length === 0 ? <Empty text={t("encounter.noSymptoms")} /> : null}
            {(enc.symptoms ?? []).map((s: any) => (
              <div key={s.id} className="text-sm py-1 border-b border-[var(--line)]">
                {locale === "ar" ? s.nameAr : s.nameEn}
                {s.notes ? ` — ${s.notes}` : ""}
              </div>
            ))}
            {canWrite ? (
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!symptom.trim()) return;
                  run("symptom", async () => {
                    await api(`/encounters/${id}/symptoms`, {
                      method: "POST",
                      body: JSON.stringify({ nameAr: symptom, nameEn: symptom }),
                    });
                    setSymptom("");
                  }, t("common.saved"));
                }}
              >
                <Input value={symptom} onChange={(e) => setSymptom(e.target.value)} placeholder={t("encounter.symptoms")} />
                <Button type="submit" disabled={busy === "symptom"}>
                  {busy === "symptom" ? t("common.saving") : t("common.add")}
                </Button>
              </form>
            ) : null}
          </Card>

          <Card>
            <h2 className="font-medium mb-2">{t("encounter.vitals")}</h2>
            {(enc.vitals ?? []).length === 0 ? <Empty text={t("encounter.noVitals")} /> : null}
            {(enc.vitals ?? []).map((v: any) => (
              <div key={v.id} className="text-sm py-1 border-b border-[var(--line)]">
                {new Date(v.recordedAt).toLocaleString(locale === "ar" ? "ar" : "en")}
                {v.systolic != null ? ` · BP ${v.systolic}/${v.diastolic ?? "—"}` : ""}
                {v.heartRate != null ? ` · HR ${v.heartRate}` : ""}
                {v.respiratoryRate != null ? ` · RR ${v.respiratoryRate}` : ""}
                {v.temperature != null ? ` · T ${v.temperature}` : ""}
                {v.spo2 != null ? ` · SpO2 ${v.spo2}` : ""}
                {v.weightKg != null ? ` · ${v.weightKg}kg` : ""}
                {v.heightCm != null ? ` · ${v.heightCm}cm` : ""}
                {v.bmi != null ? ` · BMI ${v.bmi}` : ""}
              </div>
            ))}
            {canWrite ? (
              <form
                className="mt-3 grid sm:grid-cols-3 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  run("vitals", async () => {
                    await api(`/encounters/${id}/vitals`, {
                      method: "POST",
                      body: JSON.stringify({
                        systolic: numOrUndef(vitals.systolic),
                        diastolic: numOrUndef(vitals.diastolic),
                        heartRate: numOrUndef(vitals.heartRate),
                        respiratoryRate: numOrUndef(vitals.respiratoryRate),
                        temperature: numOrUndef(vitals.temperature),
                        spo2: numOrUndef(vitals.spo2),
                        glucose: numOrUndef(vitals.glucose),
                        weightKg: numOrUndef(vitals.weightKg),
                        heightCm: numOrUndef(vitals.heightCm),
                      }),
                    });
                    setVitals({
                      systolic: "",
                      diastolic: "",
                      heartRate: "",
                      respiratoryRate: "",
                      temperature: "",
                      spo2: "",
                      glucose: "",
                      weightKg: "",
                      heightCm: "",
                    });
                  }, t("encounter.vitalsSaved"));
                }}
              >
                <Field label={t("encounter.systolic")}>
                  <Input value={vitals.systolic} onChange={(e) => setVitals({ ...vitals, systolic: e.target.value })} />
                </Field>
                <Field label={t("encounter.diastolic")}>
                  <Input value={vitals.diastolic} onChange={(e) => setVitals({ ...vitals, diastolic: e.target.value })} />
                </Field>
                <Field label={t("encounter.heartRate")}>
                  <Input value={vitals.heartRate} onChange={(e) => setVitals({ ...vitals, heartRate: e.target.value })} />
                </Field>
                <Field label={t("encounter.respiratoryRate")}>
                  <Input value={vitals.respiratoryRate} onChange={(e) => setVitals({ ...vitals, respiratoryRate: e.target.value })} />
                </Field>
                <Field label={t("encounter.temperature")}>
                  <Input value={vitals.temperature} onChange={(e) => setVitals({ ...vitals, temperature: e.target.value })} />
                </Field>
                <Field label={t("encounter.spo2")}>
                  <Input value={vitals.spo2} onChange={(e) => setVitals({ ...vitals, spo2: e.target.value })} />
                </Field>
                <Field label={t("encounter.glucose")}>
                  <Input value={vitals.glucose} onChange={(e) => setVitals({ ...vitals, glucose: e.target.value })} />
                </Field>
                <Field label={t("encounter.weightKg")}>
                  <Input value={vitals.weightKg} onChange={(e) => setVitals({ ...vitals, weightKg: e.target.value })} />
                </Field>
                <Field label={t("encounter.heightCm")}>
                  <Input value={vitals.heightCm} onChange={(e) => setVitals({ ...vitals, heightCm: e.target.value })} />
                </Field>
                <div className="sm:col-span-3">
                  <Button type="submit" disabled={busy === "vitals"}>
                    {busy === "vitals" ? t("common.saving") : t("common.save")}
                  </Button>
                </div>
              </form>
            ) : null}
          </Card>

          <Card>
            <h2 className="font-medium mb-2">{t("encounter.notes")}</h2>
            {(enc.notes ?? []).length === 0 ? <Empty text={t("encounter.noNotes")} /> : null}
            {(enc.notes ?? []).map((n: any) => (
              <div key={n.id} className="py-2 border-b border-[var(--line)]">
                <div className="text-xs text-[var(--muted)]">
                  {t(`encounter.section${n.section === "OTHER" ? "Other" : n.section.charAt(0) + n.section.slice(1).toLowerCase()}` as any)}
                  {n.author ? ` · ${locale === "ar" ? n.author.fullNameAr : n.author.fullNameEn}` : ""}
                </div>
                {editingNoteId === n.id ? (
                  <form
                    className="mt-2 space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run("notePatch", async () => {
                        await api(`/encounters/${id}/notes/${n.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ body: editingNoteBody }),
                        });
                        setEditingNoteId("");
                      }, t("encounter.noteUpdated"));
                    }}
                  >
                    <textarea
                      className="w-full rounded-2xl border border-line bg-white px-3.5 py-2.5 text-sm"
                      rows={3}
                      value={editingNoteBody}
                      onChange={(e) => setEditingNoteBody(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button type="submit" disabled={busy === "notePatch"}>
                        {busy === "notePatch" ? t("common.saving") : t("common.save")}
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => setEditingNoteId("")}>
                        {t("common.cancel")}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                )}
                {canWrite && editingNoteId !== n.id ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="mt-1 px-2 py-1 text-xs"
                    onClick={() => {
                      setEditingNoteId(n.id);
                      setEditingNoteBody(n.body);
                    }}
                  >
                    {t("common.edit")}
                  </Button>
                ) : null}
              </div>
            ))}
            {canWrite ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (!note.trim()) return;
                  run("note", async () => {
                    await api(`/encounters/${id}/notes`, {
                      method: "POST",
                      body: JSON.stringify({ body: note, section: noteSection }),
                    });
                    setNote("");
                    setNoteSection("OTHER");
                  }, t("common.saved"));
                }}
              >
                <Field label={t("encounter.section")}>
                  <Select value={noteSection} onChange={(e) => setNoteSection(e.target.value as any)}>
                    {NOTE_SECTIONS.map((s) => (
                      <option key={s} value={s}>
                        {t(`encounter.section${s === "OTHER" ? "Other" : s.charAt(0) + s.slice(1).toLowerCase()}` as any)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <textarea
                  className="w-full rounded-2xl border border-line bg-white px-3.5 py-2.5 text-sm"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("encounter.notePlaceholder")}
                />
                <Button type="submit" disabled={busy === "note"}>
                  {busy === "note" ? t("common.saving") : t("common.save")}
                </Button>
              </form>
            ) : null}
          </Card>

          <Card>
            <h2 className="font-medium mb-2">{t("patient.diagnoses")}</h2>
            {(enc.diagnoses ?? []).length === 0 ? <Empty text={t("encounter.noDiagnoses")} /> : null}
            {(enc.diagnoses ?? []).map((d: any) => (
              <div key={d.id} className="text-sm py-1 border-b border-[var(--line)] flex flex-wrap items-center gap-2">
                <span>
                  {d.isPrimary ? <Badge tone="ok">{t("encounter.primary")}</Badge> : null}{" "}
                  {d.icd10 ? `${d.icd10} · ` : ""}
                  {locale === "ar" ? d.nameAr : d.nameEn}
                </span>
                {canWrite && !d.isPrimary ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    disabled={!!busy}
                    onClick={() =>
                      run("dxPrimary", async () => {
                        await api(`/encounters/${id}/diagnoses/${d.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ isPrimary: true }),
                        });
                      }, t("common.saved"))
                    }
                  >
                    {t("encounter.setPrimary")}
                  </Button>
                ) : null}
              </div>
            ))}
            {canWrite ? (
              <form
                className="mt-3 grid sm:grid-cols-2 gap-2"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  run("dx", async () => {
                    await api(`/encounters/${id}/diagnoses`, {
                      method: "POST",
                      body: JSON.stringify({
                        nameAr: dx.nameAr || dx.nameEn,
                        nameEn: dx.nameEn || dx.nameAr,
                        icd10: dx.icd10 || undefined,
                        isPrimary: dx.isPrimary,
                      }),
                    });
                    setDx({ nameAr: "", nameEn: "", icd10: "", isPrimary: false });
                  }, t("common.saved"));
                }}
              >
                <Field label={t("encounter.nameAr")} required>
                  <Input value={dx.nameAr} onChange={(e) => setDx({ ...dx, nameAr: e.target.value })} required />
                </Field>
                <Field label={t("encounter.nameEn")} required>
                  <Input value={dx.nameEn} onChange={(e) => setDx({ ...dx, nameEn: e.target.value })} required />
                </Field>
                <Field label={t("encounter.icd10")}>
                  <Input value={dx.icd10} onChange={(e) => setDx({ ...dx, icd10: e.target.value })} />
                </Field>
                <label className="flex items-center gap-2 text-sm mt-6">
                  <input
                    type="checkbox"
                    checked={dx.isPrimary}
                    onChange={(e) => setDx({ ...dx, isPrimary: e.target.checked })}
                  />
                  {t("encounter.primary")}
                </label>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={busy === "dx"}>
                    {busy === "dx" ? t("common.saving") : t("common.add")}
                  </Button>
                </div>
              </form>
            ) : null}
          </Card>

          <Card>
            <h2 className="font-medium mb-2">{t("encounter.plan")}</h2>
            <p className="text-xs text-[var(--muted)] mb-2">{t("encounter.planHint")}</p>
            {(enc.treatmentPlans ?? []).length === 0 ? <Empty text={t("encounter.noPlan")} /> : null}
            {(enc.treatmentPlans ?? []).map((p: any) => (
              <div key={p.id} className="text-sm py-2 border-b border-[var(--line)]">
                <p className="whitespace-pre-wrap">{p.body}</p>
                {p.followUpOn ? (
                  <p className="text-xs text-[var(--muted)] mt-1">
                    {t("encounter.followUpOn")}: {String(p.followUpOn).slice(0, 10)}
                  </p>
                ) : null}
              </div>
            ))}
            {canWrite ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!plan.trim()) return;
                  run("plan", async () => {
                    await api(`/encounters/${id}/treatment-plans`, {
                      method: "POST",
                      body: JSON.stringify({ body: plan, followUpOn: followUpOn || undefined }),
                    });
                    setPlan("");
                    setFollowUpOn("");
                  }, t("common.saved"));
                }}
              >
                <textarea
                  className="w-full rounded-2xl border border-line bg-white px-3.5 py-2.5 text-sm"
                  rows={3}
                  value={plan}
                  onChange={(e) => setPlan(e.target.value)}
                />
                <Field label={t("encounter.followUpOn")}>
                  <Input type="date" value={followUpOn} onChange={(e) => setFollowUpOn(e.target.value)} />
                </Field>
                <Button type="submit" disabled={busy === "plan"}>
                  {busy === "plan" ? t("common.saving") : t("common.save")}
                </Button>
              </form>
            ) : null}
          </Card>

          <Card>
            <h2 className="font-medium mb-2">{t("encounter.orders")}</h2>
            {(enc.orders ?? []).length === 0 ? <Empty text={t("encounter.noOrders")} /> : null}
            {(enc.orders ?? []).map((o: any) => (
              <div key={o.id} className="py-2 border-t border-[var(--line)] text-sm flex flex-wrap justify-between gap-2">
                <span>
                  {o.orderNumber} · {o.orderType}
                  {o.department ? ` · ${locale === "ar" ? o.department.nameAr : o.department.nameEn}` : ""}
                  {o.items?.length ? ` · ${o.items.map((i: any) => (locale === "ar" ? i.nameAr : i.nameEn)).join(", ")}` : ""}
                  <span className="block text-xs text-[var(--muted)]">
                    {t("encounter.createdAt")}: {o.createdAt ? new Date(o.createdAt).toLocaleString(locale === "ar" ? "ar" : "en") : "—"}
                  </span>
                </span>
                <span className="flex gap-2">
                  {o.priority ? <Badge tone="info">{o.priority}</Badge> : null}
                  <Badge tone={statusTone(o.status)}>{t(`status.${o.status}`)}</Badge>
                </span>
              </div>
            ))}
            {canWrite ? (
              <div className="mt-4 space-y-4">
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const tests = labCatalog.filter((t) => labSelected.includes(t.id));
                    if (!tests.length) return;
                    run(
                      "labOrder",
                      async () => {
                        await api("/clinical-orders", {
                          method: "POST",
                          body: JSON.stringify({
                            encounterId: id,
                            patientId: enc.patientId,
                            orderType: "LAB",
                            priority: labPriority,
                            notes: labNotes || undefined,
                            items: tests.map((t: any) => ({
                              catalogCode: t.code,
                              nameAr: t.nameAr,
                              nameEn: t.nameEn,
                              labTestId: t.id,
                            })),
                          }),
                        });
                        setLabSelected([]);
                        setLabNotes("");
                        setLabPriority("ROUTINE");
                      },
                      t("encounter.labOrderCreated"),
                    );
                  }}
                >
                  <h3 className="text-sm font-medium">{t("encounter.labOrder")}</h3>
                  <Field label={t("encounter.labSearch")}>
                    <Input value={labSearch} onChange={(e) => setLabSearch(e.target.value)} />
                  </Field>
                  <div className="max-h-40 overflow-auto rounded-2xl border border-line divide-y divide-[var(--line)]">
                    {labCatalog
                      .filter((t) => {
                        const q = labSearch.trim().toLowerCase();
                        if (!q) return true;
                        return [t.code, t.nameAr, t.nameEn].some((v) => String(v ?? "").toLowerCase().includes(q));
                      })
                      .map((t: any) => {
                        const checked = labSelected.includes(t.id);
                        return (
                          <label key={t.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setLabSelected((cur) => (checked ? cur.filter((x) => x !== t.id) : [...cur, t.id]))
                              }
                            />
                            <span>
                              {t.code} · {locale === "ar" ? t.nameAr : t.nameEn}
                              {t.specimenType ? ` · ${t.specimenType}` : ""}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Field label={t("common.priority")}>
                      <Select value={labPriority} onChange={(e) => setLabPriority(e.target.value)}>
                        <option value="ROUTINE">ROUTINE</option>
                        <option value="URGENT">URGENT</option>
                        <option value="STAT">STAT</option>
                      </Select>
                    </Field>
                    <Field label={t("encounter.orderNotes")}>
                      <Input value={labNotes} onChange={(e) => setLabNotes(e.target.value)} />
                    </Field>
                  </div>
                  <Button type="submit" disabled={busy === "labOrder" || labSelected.length === 0}>
                    {busy === "labOrder" ? t("common.saving") : t("encounter.createLabOrder")}
                  </Button>
                </form>
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!pharmacyLines.length) return;
                    run(
                      "pharmacyOrder",
                      async () => {
                        await api("/clinical-orders", {
                          method: "POST",
                          body: JSON.stringify({
                            encounterId: id,
                            patientId: enc.patientId,
                            orderType: "PHARMACY",
                            priority: pharmacyPriority,
                            notes: pharmacyNotes || undefined,
                            items: pharmacyLines.map((line: any) => ({
                              catalogCode: line.code,
                              nameAr: line.nameAr,
                              nameEn: line.nameEn,
                              medicationId: line.medicationId,
                              quantity: Number(line.quantity) || 1,
                              instructions: line.instructions || undefined,
                              metadata: {
                                dosage: line.dosage,
                                frequency: line.frequency,
                                duration: line.duration,
                              },
                            })),
                          }),
                        });
                        setPharmacyLines([]);
                        setPharmacyNotes("");
                        setPharmacyPriority("ROUTINE");
                      },
                      t("encounter.pharmacyOrderCreated"),
                    );
                  }}
                >
                  <h3 className="text-sm font-medium">{t("encounter.pharmacyOrder")}</h3>
                  <Field label={t("encounter.pharmacySearch")}>
                    <Input value={pharmacySearch} onChange={(e) => setPharmacySearch(e.target.value)} />
                  </Field>
                  <div className="max-h-40 overflow-auto rounded-2xl border border-line divide-y divide-[var(--line)]">
                    {pharmacyCatalog
                      .filter((m) => {
                        const q = pharmacySearch.trim().toLowerCase();
                        if (!q) return true;
                        return [m.code, m.nameAr, m.nameEn, m.form, m.strength].some((v) =>
                          String(v ?? "").toLowerCase().includes(q),
                        );
                      })
                      .map((m: any) => {
                        const added = pharmacyLines.some((line: any) => line.medicationId === m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm"
                            onClick={() => {
                              if (added) {
                                setPharmacyLines((cur) => cur.filter((line: any) => line.medicationId !== m.id));
                                return;
                              }
                              setPharmacyLines((cur) => [
                                ...cur,
                                {
                                  medicationId: m.id,
                                  code: m.code,
                                  nameAr: m.nameAr,
                                  nameEn: m.nameEn,
                                  dosage: m.strength ?? "",
                                  frequency: "",
                                  duration: "",
                                  quantity: "1",
                                  instructions: "",
                                },
                              ]);
                            }}
                          >
                            <span>
                              {m.code} · {locale === "ar" ? m.nameAr : m.nameEn}
                              {m.form ? ` · ${m.form}` : ""}
                              {m.strength ? ` · ${m.strength}` : ""}
                            </span>
                            <span className="text-xs text-[var(--muted)]">{added ? "✓" : "+"}</span>
                          </button>
                        );
                      })}
                  </div>
                  {pharmacyLines.map((line: any) => (
                    <div key={line.medicationId} className="grid gap-2 rounded-2xl border border-line p-3 sm:grid-cols-2">
                      <div className="sm:col-span-2 text-sm font-medium">
                        {locale === "ar" ? line.nameAr : line.nameEn}
                      </div>
                      <Field label={t("orders.dosage")}>
                        <Input
                          value={line.dosage}
                          onChange={(e) =>
                            setPharmacyLines((cur) =>
                              cur.map((row: any) => (row.medicationId === line.medicationId ? { ...row, dosage: e.target.value } : row)),
                            )
                          }
                        />
                      </Field>
                      <Field label={t("orders.frequency")}>
                        <Input
                          value={line.frequency}
                          onChange={(e) =>
                            setPharmacyLines((cur) =>
                              cur.map((row: any) => (row.medicationId === line.medicationId ? { ...row, frequency: e.target.value } : row)),
                            )
                          }
                        />
                      </Field>
                      <Field label={t("orders.duration")}>
                        <Input
                          value={line.duration}
                          onChange={(e) =>
                            setPharmacyLines((cur) =>
                              cur.map((row: any) => (row.medicationId === line.medicationId ? { ...row, duration: e.target.value } : row)),
                            )
                          }
                        />
                      </Field>
                      <Field label={t("encounter.quantity")} required>
                        <Input
                          value={line.quantity}
                          onChange={(e) =>
                            setPharmacyLines((cur) =>
                              cur.map((row: any) => (row.medicationId === line.medicationId ? { ...row, quantity: e.target.value } : row)),
                            )
                          }
                          required
                        />
                      </Field>
                      <Field label={t("encounter.instructions")}>
                        <Input
                          value={line.instructions}
                          onChange={(e) =>
                            setPharmacyLines((cur) =>
                              cur.map((row: any) =>
                                row.medicationId === line.medicationId ? { ...row, instructions: e.target.value } : row,
                              ),
                            )
                          }
                        />
                      </Field>
                    </div>
                  ))}
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Field label={t("common.priority")}>
                      <Select value={pharmacyPriority} onChange={(e) => setPharmacyPriority(e.target.value)}>
                        <option value="ROUTINE">ROUTINE</option>
                        <option value="URGENT">URGENT</option>
                        <option value="STAT">STAT</option>
                      </Select>
                    </Field>
                    <Field label={t("encounter.orderNotes")}>
                      <Input value={pharmacyNotes} onChange={(e) => setPharmacyNotes(e.target.value)} />
                    </Field>
                  </div>
                  <Button type="submit" disabled={busy === "pharmacyOrder" || pharmacyLines.length === 0}>
                    {busy === "pharmacyOrder" ? t("common.saving") : t("encounter.createPharmacyOrder")}
                  </Button>
                </form>
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!nursingLines.length) return;
                    run(
                      "nursingOrder",
                      async () => {
                        await api("/clinical-orders", {
                          method: "POST",
                          body: JSON.stringify({
                            encounterId: id,
                            patientId: enc.patientId,
                            orderType: "NURSING",
                            priority: nursingPriority,
                            notes: nursingNotes || undefined,
                            items: nursingLines.map((line: any) => ({
                              catalogCode: line.code,
                              nameAr: line.nameAr,
                              nameEn: line.nameEn,
                              procedureId: line.procedureId,
                              quantity: Number(line.quantity) || 1,
                              instructions: line.instructions || undefined,
                            })),
                          }),
                        });
                        setNursingLines([]);
                        setNursingNotes("");
                        setNursingPriority("ROUTINE");
                      },
                      t("encounter.nursingOrderCreated"),
                    );
                  }}
                >
                  <h3 className="text-sm font-medium">{t("encounter.nursingOrder")}</h3>
                  <Field label={t("encounter.nursingSearch")}>
                    <Input value={nursingSearch} onChange={(e) => setNursingSearch(e.target.value)} />
                  </Field>
                  <div className="max-h-40 overflow-auto rounded-2xl border border-line divide-y divide-[var(--line)]">
                    {nursingCatalog
                      .filter((p) => {
                        const q = nursingSearch.trim().toLowerCase();
                        if (!q) return true;
                        return [p.code, p.nameAr, p.nameEn].some((v) => String(v ?? "").toLowerCase().includes(q));
                      })
                      .map((p: any) => {
                        const added = nursingLines.some((line: any) => line.procedureId === p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-brand-50"
                            onClick={() => {
                              if (added) {
                                setNursingLines((cur) => cur.filter((line: any) => line.procedureId !== p.id));
                              } else {
                                setNursingLines((cur) => [
                                  ...cur,
                                  {
                                    procedureId: p.id,
                                    code: p.code,
                                    nameAr: p.nameAr,
                                    nameEn: p.nameEn,
                                    quantity: "1",
                                    instructions: "",
                                  },
                                ]);
                              }
                            }}
                          >
                            <span>
                              {p.code} · {locale === "ar" ? p.nameAr : p.nameEn}
                            </span>
                            <span>{added ? "✓" : "+"}</span>
                          </button>
                        );
                      })}
                  </div>
                  {nursingLines.map((line: any) => (
                    <div key={line.procedureId} className="grid gap-2 rounded-2xl border border-line p-3 sm:grid-cols-2">
                      <div className="sm:col-span-2 text-sm font-medium">
                        {locale === "ar" ? line.nameAr : line.nameEn}
                      </div>
                      <Field label={t("encounter.quantity")} required>
                        <Input
                          value={line.quantity}
                          onChange={(e) =>
                            setNursingLines((cur) =>
                              cur.map((row: any) => (row.procedureId === line.procedureId ? { ...row, quantity: e.target.value } : row)),
                            )
                          }
                          required
                        />
                      </Field>
                      <Field label={t("encounter.instructions")}>
                        <Input
                          value={line.instructions}
                          onChange={(e) =>
                            setNursingLines((cur) =>
                              cur.map((row: any) =>
                                row.procedureId === line.procedureId ? { ...row, instructions: e.target.value } : row,
                              ),
                            )
                          }
                        />
                      </Field>
                    </div>
                  ))}
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Field label={t("common.priority")}>
                      <Select value={nursingPriority} onChange={(e) => setNursingPriority(e.target.value)}>
                        <option value="ROUTINE">ROUTINE</option>
                        <option value="URGENT">URGENT</option>
                        <option value="STAT">STAT</option>
                      </Select>
                    </Field>
                    <Field label={t("encounter.orderNotes")}>
                      <Input value={nursingNotes} onChange={(e) => setNursingNotes(e.target.value)} />
                    </Field>
                  </div>
                  <Button type="submit" disabled={busy === "nursingOrder" || nursingLines.length === 0}>
                    {busy === "nursingOrder" ? t("common.saving") : t("encounter.createNursingOrder")}
                  </Button>
                </form>
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!radiologyLines.length) return;
                    run(
                      "radiologyOrder",
                      async () => {
                        await api("/clinical-orders", {
                          method: "POST",
                          body: JSON.stringify({
                            encounterId: id,
                            patientId: enc.patientId,
                            orderType: "RADIOLOGY",
                            priority: radiologyPriority,
                            notes: radiologyNotes || undefined,
                            items: radiologyLines.map((line: any) => ({
                              catalogCode: line.code,
                              nameAr: line.nameAr,
                              nameEn: line.nameEn,
                              radiologyStudyId: line.radiologyStudyId,
                              quantity: Number(line.quantity) || 1,
                              instructions: line.instructions || undefined,
                            })),
                          }),
                        });
                        setRadiologyLines([]);
                        setRadiologyNotes("");
                        setRadiologyPriority("ROUTINE");
                      },
                      t("encounter.radiologyOrderCreated"),
                    );
                  }}
                >
                  <h3 className="text-sm font-medium">{t("encounter.radiologyOrder")}</h3>
                  <Field label={t("encounter.radiologySearch")}>
                    <Input value={radiologySearch} onChange={(e) => setRadiologySearch(e.target.value)} />
                  </Field>
                  <div className="max-h-40 overflow-auto rounded-2xl border border-line divide-y divide-[var(--line)]">
                    {radiologyCatalog
                      .filter((s) => {
                        const q = radiologySearch.trim().toLowerCase();
                        if (!q) return true;
                        return [s.code, s.nameAr, s.nameEn].some((v) => String(v ?? "").toLowerCase().includes(q));
                      })
                      .map((s: any) => {
                        const added = radiologyLines.some((line: any) => line.radiologyStudyId === s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-brand-50"
                            onClick={() => {
                              if (added) {
                                setRadiologyLines((cur) => cur.filter((line: any) => line.radiologyStudyId !== s.id));
                              } else {
                                setRadiologyLines((cur) => [
                                  ...cur,
                                  {
                                    radiologyStudyId: s.id,
                                    code: s.code,
                                    nameAr: s.nameAr,
                                    nameEn: s.nameEn,
                                    quantity: "1",
                                    instructions: "",
                                  },
                                ]);
                              }
                            }}
                          >
                            <span>
                              {s.code} · {locale === "ar" ? s.nameAr : s.nameEn}
                            </span>
                            <span>{added ? "✓" : "+"}</span>
                          </button>
                        );
                      })}
                  </div>
                  {radiologyLines.map((line: any) => (
                    <div key={line.radiologyStudyId} className="grid gap-2 rounded-2xl border border-line p-3 sm:grid-cols-2">
                      <div className="sm:col-span-2 text-sm font-medium">
                        {locale === "ar" ? line.nameAr : line.nameEn}
                      </div>
                      <Field label={t("encounter.quantity")} required>
                        <Input
                          value={line.quantity}
                          onChange={(e) =>
                            setRadiologyLines((cur) =>
                              cur.map((row: any) =>
                                row.radiologyStudyId === line.radiologyStudyId ? { ...row, quantity: e.target.value } : row,
                              ),
                            )
                          }
                          required
                        />
                      </Field>
                      <Field label={t("encounter.instructions")}>
                        <Input
                          value={line.instructions}
                          onChange={(e) =>
                            setRadiologyLines((cur) =>
                              cur.map((row: any) =>
                                row.radiologyStudyId === line.radiologyStudyId
                                  ? { ...row, instructions: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      </Field>
                    </div>
                  ))}
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Field label={t("common.priority")}>
                      <Select value={radiologyPriority} onChange={(e) => setRadiologyPriority(e.target.value)}>
                        <option value="ROUTINE">ROUTINE</option>
                        <option value="URGENT">URGENT</option>
                        <option value="STAT">STAT</option>
                      </Select>
                    </Field>
                    <Field label={t("encounter.orderNotes")}>
                      <Input value={radiologyNotes} onChange={(e) => setRadiologyNotes(e.target.value)} />
                    </Field>
                  </div>
                  <Button type="submit" disabled={busy === "radiologyOrder" || radiologyLines.length === 0}>
                    {busy === "radiologyOrder" ? t("common.saving") : t("encounter.createRadiologyOrder")}
                  </Button>
                </form>
                <form
                  className="space-y-2 border-t border-line pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!referral.reason.trim() || !referral.requestedService.trim()) return;
                    run(
                      "referralOrder",
                      async () => {
                        const metadata: Record<string, string> = {
                          destinationKind: referral.destinationKind,
                          reason: referral.reason.trim(),
                          requestedService: referral.requestedService.trim(),
                        };
                        if (referral.clinicalSummary.trim()) metadata.clinicalSummary = referral.clinicalSummary.trim();
                        if (referral.destinationKind === "INTERNAL_DOCTOR") {
                          metadata.targetDoctorId = referral.targetDoctorId;
                        } else if (referral.destinationKind === "INTERNAL_DEPARTMENT") {
                          metadata.targetDepartmentId = referral.targetDepartmentId;
                        } else {
                          metadata.externalName = referral.externalName.trim();
                          metadata.externalSpecialty = referral.externalSpecialty.trim();
                          metadata.externalFacility = referral.externalFacility.trim();
                        }
                        await api("/clinical-orders", {
                          method: "POST",
                          body: JSON.stringify({
                            encounterId: id,
                            patientId: enc.patientId,
                            orderType: "REFERRAL",
                            priority: referral.priority,
                            items: [
                              {
                                nameAr: referral.requestedService,
                                nameEn: referral.requestedService,
                                metadata,
                              },
                            ],
                          }),
                        });
                        setReferral({
                          destinationKind: "INTERNAL_DOCTOR",
                          targetDoctorId: "",
                          targetDepartmentId: "",
                          externalName: "",
                          externalSpecialty: "",
                          externalFacility: "",
                          reason: "",
                          clinicalSummary: "",
                          requestedService: "",
                          priority: "ROUTINE",
                        });
                      },
                      t("encounter.referralOrderCreated"),
                    );
                  }}
                >
                  <h3 className="text-sm font-medium">{t("encounter.referralOrder")}</h3>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Field label={t("encounter.referralDestinationKind")}>
                      <Select
                        value={referral.destinationKind}
                        onChange={(e) => setReferral({ ...referral, destinationKind: e.target.value })}
                      >
                        <option value="INTERNAL_DOCTOR">{t("encounter.referralInternalDoctor")}</option>
                        <option value="INTERNAL_DEPARTMENT">{t("encounter.referralInternalDepartment")}</option>
                        <option value="EXTERNAL">{t("encounter.referralExternal")}</option>
                      </Select>
                    </Field>
                    <Field label={t("common.priority")}>
                      <Select
                        value={referral.priority}
                        onChange={(e) => setReferral({ ...referral, priority: e.target.value })}
                      >
                        <option value="ROUTINE">ROUTINE</option>
                        <option value="URGENT">URGENT</option>
                        <option value="STAT">STAT</option>
                      </Select>
                    </Field>
                    {referral.destinationKind === "INTERNAL_DOCTOR" ? (
                      <Field label={t("encounter.referralTargetDoctor")} required>
                        <Select
                          value={referral.targetDoctorId}
                          onChange={(e) => setReferral({ ...referral, targetDoctorId: e.target.value })}
                          required
                        >
                          <option value="">{t("common.select")}</option>
                          {doctors
                            .filter((d) => d.id !== user?.id)
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {locale === "ar" ? d.fullNameAr : d.fullNameEn}
                              </option>
                            ))}
                        </Select>
                      </Field>
                    ) : null}
                    {referral.destinationKind === "INTERNAL_DEPARTMENT" ? (
                      <Field label={t("encounter.referralTargetDepartment")} required>
                        <Select
                          value={referral.targetDepartmentId}
                          onChange={(e) => setReferral({ ...referral, targetDepartmentId: e.target.value })}
                          required
                        >
                          <option value="">{t("common.select")}</option>
                          {departments
                            .filter((d) => d.type === "CLINIC" || d.type === "NURSING")
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {locale === "ar" ? d.nameAr : d.nameEn}
                              </option>
                            ))}
                        </Select>
                      </Field>
                    ) : null}
                    {referral.destinationKind === "EXTERNAL" ? (
                      <>
                        <Field label={t("encounter.referralExternalName")} required>
                          <Input
                            value={referral.externalName}
                            onChange={(e) => setReferral({ ...referral, externalName: e.target.value })}
                            required
                          />
                        </Field>
                        <Field label={t("encounter.referralExternalSpecialty")}>
                          <Input
                            value={referral.externalSpecialty}
                            onChange={(e) => setReferral({ ...referral, externalSpecialty: e.target.value })}
                          />
                        </Field>
                        <Field label={t("encounter.referralExternalFacility")} required>
                          <Input
                            value={referral.externalFacility}
                            onChange={(e) => setReferral({ ...referral, externalFacility: e.target.value })}
                            required
                          />
                        </Field>
                      </>
                    ) : null}
                    <Field label={t("encounter.referralRequestedService")} required>
                      <Input
                        value={referral.requestedService}
                        onChange={(e) => setReferral({ ...referral, requestedService: e.target.value })}
                        required
                      />
                    </Field>
                    <Field label={t("encounter.referralReason")} required>
                      <Input
                        value={referral.reason}
                        onChange={(e) => setReferral({ ...referral, reason: e.target.value })}
                        required
                      />
                    </Field>
                  </div>
                  <Field label={t("encounter.referralClinicalSummary")}>
                    <Input
                      value={referral.clinicalSummary}
                      onChange={(e) => setReferral({ ...referral, clinicalSummary: e.target.value })}
                    />
                  </Field>
                  <Button
                    type="submit"
                    disabled={
                      busy === "referralOrder" ||
                      !referral.reason.trim() ||
                      !referral.requestedService.trim() ||
                      (referral.destinationKind === "INTERNAL_DOCTOR" && !referral.targetDoctorId) ||
                      (referral.destinationKind === "INTERNAL_DEPARTMENT" && !referral.targetDepartmentId) ||
                      (referral.destinationKind === "EXTERNAL" &&
                        (!referral.externalName.trim() || !referral.externalFacility.trim()))
                    }
                  >
                    {busy === "referralOrder" ? t("common.saving") : t("encounter.createReferralOrder")}
                  </Button>
                </form>
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!otherItem.nameAr.trim() && !otherItem.nameEn.trim()) return;
                  run(
                    "order",
                    async () => {
                      await api("/clinical-orders", {
                        method: "POST",
                        body: JSON.stringify({
                          encounterId: id,
                          patientId: enc.patientId,
                          orderType: "OTHER",
                          priority: otherItem.priority,
                          notes: otherItem.notes || undefined,
                          items: [
                            {
                              nameAr: otherItem.nameAr || otherItem.nameEn,
                              nameEn: otherItem.nameEn || otherItem.nameAr,
                              quantity: Number(otherItem.quantity) || 1,
                              instructions: otherItem.instructions || undefined,
                            },
                          ],
                        }),
                      });
                      setOtherItem({
                        nameAr: "",
                        nameEn: "",
                        quantity: "1",
                        instructions: "",
                        notes: "",
                        priority: "ROUTINE",
                      });
                    },
                    t("encounter.orderCreated"),
                  );
                }}
              >
                <h3 className="text-sm font-medium">{t("encounter.genericOrder")}</h3>
                <div className="grid sm:grid-cols-2 gap-2">
                  <Field label={t("encounter.nameAr")} required>
                    <Input
                      value={otherItem.nameAr}
                      onChange={(e) => setOtherItem({ ...otherItem, nameAr: e.target.value })}
                      required
                    />
                  </Field>
                  <Field label={t("encounter.nameEn")} required>
                    <Input
                      value={otherItem.nameEn}
                      onChange={(e) => setOtherItem({ ...otherItem, nameEn: e.target.value })}
                      required
                    />
                  </Field>
                  <Field label={t("encounter.quantity")}>
                    <Input
                      value={otherItem.quantity}
                      onChange={(e) => setOtherItem({ ...otherItem, quantity: e.target.value })}
                    />
                  </Field>
                  <Field label={t("common.priority")}>
                    <Select
                      value={otherItem.priority}
                      onChange={(e) => setOtherItem({ ...otherItem, priority: e.target.value })}
                    >
                      <option value="ROUTINE">ROUTINE</option>
                      <option value="URGENT">URGENT</option>
                      <option value="STAT">STAT</option>
                    </Select>
                  </Field>
                </div>
                <Field label={t("encounter.instructions")}>
                  <Input
                    value={otherItem.instructions}
                    onChange={(e) => setOtherItem({ ...otherItem, instructions: e.target.value })}
                  />
                </Field>
                <Field label={t("encounter.orderNotes")}>
                  <Input
                    value={otherItem.notes}
                    onChange={(e) => setOtherItem({ ...otherItem, notes: e.target.value })}
                  />
                </Field>
                <Button type="submit" disabled={busy === "order"}>
                  {busy === "order" ? t("common.saving") : t("encounter.createGenericOrder")}
                </Button>
              </form>
              </div>
            ) : null}
          </Card>

          <Card>
            <h2 className="font-medium mb-2">{t("encounter.timeline")}</h2>
            {timeline.length === 0 ? <Empty text={t("encounter.noTimeline")} /> : null}
            {timeline.map((ev: any) => (
              <div key={ev.id} className="text-sm py-1 border-b border-[var(--line)]">
                <span className="text-xs text-[var(--muted)]">{new Date(ev.occurredAt).toLocaleString(locale === "ar" ? "ar" : "en")}</span>
                {" · "}
                {locale === "ar" ? ev.titleAr : ev.titleEn}
              </div>
            ))}
          </Card>
        </>
      ) : null}
    </div>
  );
}
