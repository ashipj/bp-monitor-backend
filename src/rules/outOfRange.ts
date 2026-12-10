// Section 4.3: out-of-range alert rule. All comparisons are strict.

export interface BpValues {
  systolic: number;
  diastolic: number;
  pulse: number | null;
}

export function isOutOfRange({ systolic, diastolic, pulse }: BpValues): boolean {
  return (
    systolic > 150 ||
    diastolic > 90 ||
    systolic < 110 ||
    diastolic < 60 ||
    (pulse !== null && pulse > 100) ||
    (pulse !== null && pulse < 50)
  );
}
