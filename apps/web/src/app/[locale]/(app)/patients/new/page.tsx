"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import { PatientForm } from "@/features/patients/patient-form";

export default function NewPatientPage() {
  const t = useTranslations();
  const router = useRouter();
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">{t("patient.new")}</h1>
      <PatientForm submitPath="/patients" onSaved={(p) => router.push(`/patients/${p.id}?created=1`)} />
    </div>
  );
}
