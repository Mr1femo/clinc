"use client";

import { FormEvent, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, ApiError } from "@/lib/api";
import { Button, Card, Field, Input, Select } from "@/components/ui/ui";

export type PatientFormValue = {
  fullNameAr: string;
  fullNameEn: string;
  dateOfBirth: string;
  gender: string;
  phone: string;
  secondaryPhone: string;
  email: string;
  addressAr: string;
  addressEn: string;
  city: string;
  country: string;
  nationality: string;
  bloodType: string;
  maritalStatus: string;
  occupation: string;
  emergencyName: string;
  emergencyRelationship: string;
  emergencyPhone: string;
  emergencyContactType: string;
  conditionAr: string;
  conditionEn: string;
  doctorKind: "INTERNAL" | "EXTERNAL" | "";
  internalDoctorId: string;
  externalDoctorName: string;
  specialty: string;
  clinicName: string;
  lastVisitOn: string;
  doctorNotes: string;
};

const empty: PatientFormValue = {
  fullNameAr: "",
  fullNameEn: "",
  dateOfBirth: "",
  gender: "MALE",
  phone: "",
  secondaryPhone: "",
  email: "",
  addressAr: "",
  addressEn: "",
  city: "",
  country: "",
  nationality: "",
  bloodType: "",
  maritalStatus: "",
  occupation: "",
  emergencyName: "",
  emergencyRelationship: "",
  emergencyPhone: "",
  emergencyContactType: "COMPANION",
  conditionAr: "",
  conditionEn: "",
  doctorKind: "",
  internalDoctorId: "",
  externalDoctorName: "",
  specialty: "",
  clinicName: "",
  lastVisitOn: "",
  doctorNotes: "",
};

function toPayload(form: PatientFormValue, forceCreate = false, includeRegistrationExtras = false) {
  const emergencyContacts =
    form.emergencyName && form.emergencyPhone
      ? [
          {
            name: form.emergencyName,
            relationship: form.emergencyRelationship || "other",
            phone: form.emergencyPhone,
            contactType: form.emergencyContactType || "COMPANION",
          },
        ]
      : undefined;
  const reportedConditions =
    includeRegistrationExtras && form.conditionAr.trim()
      ? [{ nameAr: form.conditionAr.trim(), nameEn: form.conditionEn.trim() || undefined }]
      : undefined;
  const previousDoctors =
    includeRegistrationExtras && form.doctorKind === "INTERNAL" && form.internalDoctorId
      ? [{ kind: "INTERNAL", internalDoctorId: form.internalDoctorId }]
      : includeRegistrationExtras && form.doctorKind === "EXTERNAL" && form.externalDoctorName.trim()
        ? [
            {
              kind: "EXTERNAL",
              name: form.externalDoctorName.trim(),
              specialty: form.specialty || undefined,
              clinicName: form.clinicName || undefined,
              lastVisitOn: form.lastVisitOn || undefined,
              notes: form.doctorNotes || undefined,
            },
          ]
        : undefined;
  return {
    fullNameAr: form.fullNameAr,
    fullNameEn: form.fullNameEn || undefined,
    dateOfBirth: form.dateOfBirth,
    gender: form.gender,
    phone: form.phone,
    secondaryPhone: form.secondaryPhone || undefined,
    email: form.email || undefined,
    addressAr: form.addressAr || undefined,
    addressEn: form.addressEn || undefined,
    city: form.city || undefined,
    country: form.country || undefined,
    nationality: form.nationality || undefined,
    bloodType: form.bloodType || undefined,
    maritalStatus: form.maritalStatus || undefined,
    occupation: form.occupation || undefined,
    emergencyContacts,
    reportedConditions,
    previousDoctors,
    forceCreate,
  };
}

export function PatientForm({
  initial,
  submitPath,
  method = "POST",
  onSaved,
}: {
  initial?: Partial<PatientFormValue>;
  submitPath: string;
  method?: "POST" | "PATCH";
  onSaved: (patient: any) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const isCreate = method === "POST";
  const [form, setForm] = useState<PatientFormValue>({ ...empty, ...initial });
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [matches, setMatches] = useState<any[] | null>(null);
  const [doctors, setDoctors] = useState<any[]>([]);

  useEffect(() => {
    if (!isCreate) return;
    api<any[]>("/doctors")
      .then(setDoctors)
      .catch(() => setDoctors([]));
  }, [isCreate]);

  function set<K extends keyof PatientFormValue>(key: K, value: PatientFormValue[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(forceCreate = false) {
    setErr("");
    if (form.emergencyName || form.emergencyPhone || form.emergencyRelationship) {
      if (!form.emergencyName || !form.emergencyPhone) {
        setErr(t("patient.companionIncomplete"));
        return;
      }
    }
    setSaving(true);
    try {
      const patient = await api<any>(submitPath, {
        method,
        body: JSON.stringify(toPayload(form, forceCreate, isCreate)),
      });
      setMatches(null);
      onSaved(patient);
    } catch (e: any) {
      if (e instanceof ApiError && (e.code === "POSSIBLE_DUPLICATE" || e.status === 409)) {
        setMatches((e.matches as any[]) ?? []);
        setErr(t("patient.duplicateWarning"));
        return;
      }
      setErr(typeof e.message === "string" ? e.message : t("common.error"));
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await submit(false);
  }

  return (
    <form className="space-y-5" onSubmit={onSubmit}>
      <Card className="grid md:grid-cols-2 gap-3">
        <h2 className="md:col-span-2 font-medium">{t("patient.personal")}</h2>
        <Field label={t("patient.fullNameAr")} required>
          <Input value={form.fullNameAr} onChange={(e) => set("fullNameAr", e.target.value)} required minLength={2} />
        </Field>
        <Field label={t("patient.fullNameEn")} hint={t("patient.optional")}>
          <Input value={form.fullNameEn} onChange={(e) => set("fullNameEn", e.target.value)} minLength={2} />
        </Field>
        <Field label={t("patient.dob")} required>
          <Input type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} required />
        </Field>
        <Field label={t("patient.gender")} required>
          <Select value={form.gender} onChange={(e) => set("gender", e.target.value)}>
            <option value="MALE">{t("patient.male")}</option>
            <option value="FEMALE">{t("patient.female")}</option>
            <option value="OTHER">{t("patient.other")}</option>
            <option value="UNKNOWN">{t("patient.unknown")}</option>
          </Select>
        </Field>
      </Card>

      <Card className="grid md:grid-cols-2 gap-3">
        <h2 className="md:col-span-2 font-medium">{t("patient.contact")}</h2>
        <Field label={t("patient.primaryPhone")} required>
          <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} required />
        </Field>
        <Field label={t("patient.secondaryPhone")} hint={t("patient.optional")}>
          <Input value={form.secondaryPhone} onChange={(e) => set("secondaryPhone", e.target.value)} />
        </Field>
        <Field label={t("patient.email")} hint={t("patient.optional")}>
          <Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field label={t("patient.city")}>
          <Input value={form.city} onChange={(e) => set("city", e.target.value)} />
        </Field>
        <Field label={t("patient.addressAr")}>
          <Input value={form.addressAr} onChange={(e) => set("addressAr", e.target.value)} />
        </Field>
        <Field label={t("patient.addressEn")}>
          <Input value={form.addressEn} onChange={(e) => set("addressEn", e.target.value)} />
        </Field>
      </Card>

      <Card className="grid md:grid-cols-2 gap-3">
        <h2 className="md:col-span-2 font-medium">{t("patient.companion")}</h2>
        <p className="md:col-span-2 text-xs text-[var(--muted)]">{t("patient.optional")}</p>
        <Field label={t("patient.companionName")}>
          <Input value={form.emergencyName} onChange={(e) => set("emergencyName", e.target.value)} />
        </Field>
        <Field label={t("common.phone")}>
          <Input value={form.emergencyPhone} onChange={(e) => set("emergencyPhone", e.target.value)} />
        </Field>
        <Field label={t("patient.relationship")}>
          <Input value={form.emergencyRelationship} onChange={(e) => set("emergencyRelationship", e.target.value)} />
        </Field>
        <Field label={t("patient.contactType")}>
          <Select value={form.emergencyContactType} onChange={(e) => set("emergencyContactType", e.target.value)}>
            <option value="COMPANION">{t("patient.contactCompanion")}</option>
            <option value="EMERGENCY">{t("patient.contactEmergency")}</option>
            <option value="FAMILY">{t("patient.contactFamily")}</option>
            <option value="OTHER">{t("patient.other")}</option>
          </Select>
        </Field>
      </Card>

      {isCreate ? (
        <Card className="grid md:grid-cols-2 gap-3">
          <h2 className="md:col-span-2 font-medium">{t("patient.reportedConditions")}</h2>
          <p className="md:col-span-2 text-xs text-[var(--muted)]">{t("patient.reportedHint")}</p>
          <Field label={t("patient.conditionNameAr")}>
            <Input value={form.conditionAr} onChange={(e) => set("conditionAr", e.target.value)} />
          </Field>
          <Field label={t("patient.conditionNameEn")} hint={t("patient.optional")}>
            <Input value={form.conditionEn} onChange={(e) => set("conditionEn", e.target.value)} />
          </Field>
        </Card>
      ) : null}

      {isCreate ? (
        <Card className="grid md:grid-cols-2 gap-3">
          <h2 className="md:col-span-2 font-medium">{t("patient.previousDoctor")}</h2>
          <Field label={t("patient.doctorKind")}>
            <Select value={form.doctorKind} onChange={(e) => set("doctorKind", e.target.value as PatientFormValue["doctorKind"])}>
              <option value="">{t("patient.none")}</option>
              <option value="INTERNAL">{t("patient.internalDoctor")}</option>
              <option value="EXTERNAL">{t("patient.externalDoctor")}</option>
            </Select>
          </Field>
          {form.doctorKind === "INTERNAL" ? (
            <Field label={t("patient.internalDoctor")} required>
              <Select value={form.internalDoctorId} onChange={(e) => set("internalDoctorId", e.target.value)} required>
                <option value="">{t("common.select")}</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {locale === "ar" ? d.fullNameAr : d.fullNameEn}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {form.doctorKind === "EXTERNAL" ? (
            <>
              <Field label={t("patient.doctorName")} required>
                <Input value={form.externalDoctorName} onChange={(e) => set("externalDoctorName", e.target.value)} required />
              </Field>
              <Field label={t("patient.specialty")}>
                <Input value={form.specialty} onChange={(e) => set("specialty", e.target.value)} />
              </Field>
              <Field label={t("patient.clinicName")}>
                <Input value={form.clinicName} onChange={(e) => set("clinicName", e.target.value)} />
              </Field>
              <Field label={t("patient.lastVisitOn")}>
                <Input type="date" value={form.lastVisitOn} onChange={(e) => set("lastVisitOn", e.target.value)} />
              </Field>
              <Field label={t("patient.notes")}>
                <Input value={form.doctorNotes} onChange={(e) => set("doctorNotes", e.target.value)} />
              </Field>
            </>
          ) : null}
        </Card>
      ) : null}

      <Card className="grid md:grid-cols-2 gap-3">
        <h2 className="md:col-span-2 font-medium">{t("patient.additional")}</h2>
        <Field label={t("patient.bloodType")}>
          <Input value={form.bloodType} onChange={(e) => set("bloodType", e.target.value)} />
        </Field>
        <Field label={t("patient.nationality")}>
          <Input value={form.nationality} onChange={(e) => set("nationality", e.target.value)} />
        </Field>
        <Field label={t("patient.maritalStatus")}>
          <Select value={form.maritalStatus} onChange={(e) => set("maritalStatus", e.target.value)}>
            <option value="" />
            <option value="SINGLE">{t("patient.single")}</option>
            <option value="MARRIED">{t("patient.married")}</option>
            <option value="DIVORCED">{t("patient.divorced")}</option>
            <option value="WIDOWED">{t("patient.widowed")}</option>
          </Select>
        </Field>
        <Field label={t("patient.occupation")}>
          <Input value={form.occupation} onChange={(e) => set("occupation", e.target.value)} />
        </Field>
        <Field label={t("patient.country")}>
          <Input value={form.country} onChange={(e) => set("country", e.target.value)} />
        </Field>
      </Card>

      {err ? <p className="text-sm text-red-700">{err}</p> : null}
      {matches?.length ? (
        <Card className="space-y-2 border-amber-200 bg-amber-50">
          <p className="text-sm font-medium">{t("patient.duplicateCode")}: {t("patient.duplicateWarning")}</p>
          {matches.map((m) => (
            <div key={m.id} className="text-sm">
              {m.patientNumber ?? m.mrn} · {locale === "ar" ? m.fullNameAr : m.fullNameEn} · {m.phone}
            </div>
          ))}
          <Button type="button" disabled={saving} onClick={() => submit(true)}>
            {t("patient.continueAnyway")}
          </Button>
        </Card>
      ) : null}
      <Button type="submit" disabled={saving}>
        {saving ? t("common.saving") : t("common.save")}
      </Button>
    </form>
  );
}
