export function presentPatient<T extends { mrn: string }>(patient: T) {
  return { ...patient, patientNumber: patient.mrn };
}
