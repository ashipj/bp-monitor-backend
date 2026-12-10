// Shared API types: copied unchanged from bp-monitor-context section 6.2.
// Do not edit without changing the contract in both projects.

export type Slot = 'morning' | 'noon' | 'night';
export type MedicineStatus = 'taken' | 'missed' | 'pending';

export interface Reading {
  id: string;              // UUID v4
  systolic: number;        // integer
  diastolic: number;       // integer
  pulse: number | null;    // integer or null
  takenAt: string;         // "YYYY-MM-DDTHH:mm:ss+05:30"
  slot: Slot;              // assigned by backend
  date: string;            // "YYYY-MM-DD" (IST date of takenAt)
  createdAt: string;       // "YYYY-MM-DDTHH:mm:ss+05:30"
}

export interface NewReadingRequest {
  systolic: number;
  diastolic: number;
  pulse?: number | null;
  takenAt: string;
}

export interface Pause { startDate: string; endDate: string; }

export interface DaySummary {
  date: string;
  morning: Reading[];      // may be empty (shown as "Missing")
  night: Reading[];        // may be empty (shown as "Missing")
  medicine: MedicineStatus;
}

export type ErrorCode =
  | 'VALIDATION_FAILED' | 'BAD_REQUEST' | 'FORBIDDEN_ROLE'
  | 'NOT_FOUND' | 'INTERNAL';

export interface FieldError {
  field: 'systolic' | 'diastolic' | 'pulse' | 'takenAt' | 'endDate' | 'from' | 'to' | 'fcmToken';
  code: string;            // see sections 4.1 and 6.4
  message: string;
}

export interface ApiError {
  error: ErrorCode;
  message: string;
  details?: FieldError[];  // present for VALIDATION_FAILED and BAD_REQUEST
}

// Response bodies
export interface CreateReadingResponse { reading: Reading; }
export interface TodayReadingsResponse { date: string; readings: Reading[]; }
export interface MedicineTakenResponse { date: string; confirmedAt: string; alreadyConfirmed: boolean; }
export interface PauseResponse { pause: Pause | null; }
export interface SummaryResponse { today: DaySummary; yesterday: DaySummary; }
export interface ReadingsRangeResponse { from: string; to: string; readings: Reading[]; }
export interface MedicineRangeResponse { from: string; to: string; days: { date: string; status: MedicineStatus }[]; }
export interface SetPauseRequest { endDate: string; }
export interface RegisterDeviceRequest { fcmToken: string; }
