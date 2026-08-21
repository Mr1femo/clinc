import { BadRequestException } from "@nestjs/common";

/**
 * Physiological ranges for consultation vitals.
 * Chosen to reject impossible values without blocking legitimate clinical extremes
 * (shock, fever, pediatric rates, obesity, hypoglycemia).
 *
 * systolic        50–250 mmHg
 * diastolic       20–160 mmHg
 * heartRate       30–250 bpm
 * respiratoryRate 4–80 /min
 * temperature     32.0–43.0 °C
 * spo2            50–100 %
 * glucose         1.0–800 (mg/dL or mmol/L; wide by design)
 * weightKg        0.5–400 kg
 * heightCm        30–250 cm
 *
 * SYS must be greater than DIA when both are present.
 * BMI is computed, never stored: weightKg / (heightM²), one decimal.
 */
export const VITAL_RANGES = {
  systolic: { min: 50, max: 250 },
  diastolic: { min: 20, max: 160 },
  heartRate: { min: 30, max: 250 },
  respiratoryRate: { min: 4, max: 80 },
  temperature: { min: 32, max: 43 },
  spo2: { min: 50, max: 100 },
  glucose: { min: 1, max: 800 },
  weightKg: { min: 0.5, max: 400 },
  heightCm: { min: 30, max: 250 },
} as const;

export type VitalMeasurements = {
  systolic?: number;
  diastolic?: number;
  heartRate?: number;
  respiratoryRate?: number;
  temperature?: number;
  spo2?: number;
  glucose?: number;
  weightKg?: number;
  heightCm?: number;
  notes?: string;
};

const MEASUREMENT_KEYS = [
  "systolic",
  "diastolic",
  "heartRate",
  "respiratoryRate",
  "temperature",
  "spo2",
  "glucose",
  "weightKg",
  "heightCm",
] as const;

export function recordedFields(dto: VitalMeasurements): string[] {
  return MEASUREMENT_KEYS.filter((key) => dto[key] != null);
}

export function computeBmi(weightKg?: number | null, heightCm?: number | null): number | null {
  if (weightKg == null || heightCm == null || heightCm <= 0 || weightKg <= 0) return null;
  const heightM = heightCm / 100;
  return Math.round((weightKg / (heightM * heightM)) * 10) / 10;
}

export function presentVital<T extends Record<string, unknown>>(row: T) {
  const weightKg = toNum(row.weightKg);
  const heightCm = toNum(row.heightCm);
  return {
    ...row,
    temperature: toNum(row.temperature),
    glucose: toNum(row.glucose),
    weightKg,
    heightCm,
    bmi: computeBmi(weightKg, heightCm),
  };
}

function toNum(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function assertVitals(dto: VitalMeasurements) {
  if (!recordedFields(dto).length) {
    throw new BadRequestException("At least one vital measurement is required");
  }
  inRange("systolic", dto.systolic, VITAL_RANGES.systolic);
  inRange("diastolic", dto.diastolic, VITAL_RANGES.diastolic);
  inRange("heartRate", dto.heartRate, VITAL_RANGES.heartRate);
  inRange("respiratoryRate", dto.respiratoryRate, VITAL_RANGES.respiratoryRate);
  inRange("temperature", dto.temperature, VITAL_RANGES.temperature);
  inRange("spo2", dto.spo2, VITAL_RANGES.spo2);
  inRange("glucose", dto.glucose, VITAL_RANGES.glucose);
  inRange("weightKg", dto.weightKg, VITAL_RANGES.weightKg);
  inRange("heightCm", dto.heightCm, VITAL_RANGES.heightCm);
  if (dto.systolic != null && dto.diastolic != null && dto.systolic <= dto.diastolic) {
    throw new BadRequestException("Systolic pressure must be greater than diastolic");
  }
  if (dto.spo2 != null && dto.spo2 > 100) {
    throw new BadRequestException("SpO2 cannot exceed 100");
  }
}

function inRange(label: string, value: number | undefined, range: { min: number; max: number }) {
  if (value == null) return;
  if (!Number.isFinite(value) || value < range.min || value > range.max) {
    throw new BadRequestException(`${label} must be between ${range.min} and ${range.max}`);
  }
}
