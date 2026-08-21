"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import { api } from "@/lib/api";
import { PatientForm } from "@/features/patients/patient-form";

export default function EditPatientPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations();
  const router = useRouter();
  const [id, setId] = useState("");
  const [patient, setPatient] = useState<any>(null);
  useEffect(() => {
    params.then((p) => setId(p.id));
  }, [params]);
  useEffect(() => {
    if (!id) return;
    api<any>(`/patients/${id}`).then(setPatient).catch(() => setPatient(null));
  }, [id]);
  if (!patient) return <p>{t("common.loading")}</p>;
  const contact = patient.emergencyContacts?.[0];
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">{t("patient.edit")}</h1>
      <PatientForm
        method="PATCH"
        submitPath={`/patients/${id}`}
        initial={{
          fullNameAr: patient.fullNameAr,
          fullNameEn: patient.fullNameEn,
          dateOfBirth: String(patient.dateOfBirth).slice(0, 10),
          gender: patient.gender,
          phone: patient.phone,
          secondaryPhone: patient.secondaryPhone ?? "",
          email: patient.email ?? "",
          addressAr: patient.addressAr ?? "",
          addressEn: patient.addressEn ?? "",
          city: patient.city ?? "",
          country: patient.country ?? "",
          nationality: patient.nationality ?? "",
          bloodType: patient.bloodType ?? "",
          maritalStatus: patient.maritalStatus ?? "",
          occupation: patient.occupation ?? "",
          emergencyName: contact?.name ?? "",
          emergencyRelationship: contact?.relationship ?? "",
          emergencyPhone: contact?.phone ?? "",
          emergencyContactType: contact?.contactType ?? "COMPANION",
        }}
        onSaved={() => router.push(`/patients/${id}?updated=1`)}
      />
    </div>
  );
}
