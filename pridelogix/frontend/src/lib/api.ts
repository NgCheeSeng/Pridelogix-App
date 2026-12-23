import type {
  ArrivalPreference,
  BookingConfirmationResponse,
  BookingPayload,
  CargoType,
  CustomerMatchResponse,
  MonthAvailabilityResponse,
  OutlookResponse,
  RescheduleAlternative,
  RuntimeChangesResponse,
  ShiftWorkResponse,
  SystemStatusResponse,
  VehicleFormat,
  VehicleType,
  WeeklyRosterDay,
} from "./schemas";

export class ApiError extends Error {
  status: number;
  reasonCode: string;
  alternatives: RescheduleAlternative[];
  detail: Record<string, unknown>;
  isNetworkOutage: boolean;

  constructor(
    status: number,
    message: string,
    opts?: {
      reasonCode?: string;
      alternatives?: RescheduleAlternative[];
      detail?: Record<string, unknown>;
      isNetworkOutage?: boolean;
    }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.reasonCode = opts?.reasonCode ?? "api_error";
    this.alternatives = opts?.alternatives ?? [];
    this.detail = opts?.detail ?? {};
    this.isNetworkOutage = opts?.isNetworkOutage ?? false;
  }
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof ArrayBuffer || init.body instanceof Uint8Array)
          ? { "Content-Type": "application/json" }
          : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(
      0,
      "Cannot reach the local PrideLogix backend on this PC. Check that the local server is running (no internet connection is required).",
      { reasonCode: "local_backend_unreachable", isNetworkOutage: true }
    );
  }

  let data: unknown = null;
  const ct = resp.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    data = await resp.json();
  } else {
    const txt = await resp.text();
    data = txt ? { detail: { message: txt } } : null;
  }

  if (!resp.ok) {
    const rawDetail = (data as { detail?: unknown })?.detail;
    const detailObj =
      rawDetail && typeof rawDetail === "object"
        ? (rawDetail as Record<string, unknown>)
        : { message: typeof rawDetail === "string" ? rawDetail : `Request failed (${resp.status})` };
    throw new ApiError(resp.status, String(detailObj.message ?? `Request failed (${resp.status})`), {
      reasonCode: String(detailObj.reason_code ?? "api_error"),
      alternatives: Array.isArray(detailObj.alternatives)
        ? (detailObj.alternatives as RescheduleAlternative[])
        : [],
      detail: detailObj,
    });
  }
  return data as T;
}

export const api = {
  getChanges: () => requestJson<RuntimeChangesResponse>("/api/v1/changes"),

  refreshClock: () => requestJson<Record<string, unknown>>("/api/v1/clock/refresh", { method: "POST" }),

  getAvailability: (params: {
    month: string;
    vehicle_type: VehicleType;
    vehicle_format: VehicleFormat;
    cargo_type: CargoType;
    arrival_preference: ArrivalPreference;
  }) => {
    const qs = new URLSearchParams(params).toString();
    return requestJson<MonthAvailabilityResponse>(`/api/v1/availability?${qs}`);
  },

  submitBooking: (payload: BookingPayload, idempotencyKey: string) =>
    requestJson<BookingConfirmationResponse>("/api/v1/bookings", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    }),

  getShift: (day: string) => requestJson<ShiftWorkResponse>(`/api/v1/shifts/${day}`),

  recordArrival: (bookingId: string, expectedRevision: number, idempotencyKey: string) =>
    requestJson<Record<string, unknown>>(`/api/v1/bookings/${bookingId}/arrival-now`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ expected_revision: expectedRevision }),
    }),

  completeStage: (
    bookingId: string,
    payload: {
      expected_stage: "unloading_finish" | "stock_visible";
      expected_revision: number;
      actual_quantity?: number | null;
      actual_unit?: "cartons" | "pallets" | null;
      quantity_confirmed?: boolean;
    },
    idempotencyKey: string
  ) =>
    requestJson<Record<string, unknown>>(`/api/v1/bookings/${bookingId}/complete`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    }),

  getRescheduleOptions: (bookingId: string) =>
    requestJson<{
      booking_id: string;
      request_id: string;
      original_day: string;
      original_eta: string | null;
      source_revision: number;
      alternatives: RescheduleAlternative[];
    }>(`/api/v1/bookings/${bookingId}/reschedule-options`),

  commitReschedule: (
    bookingId: string,
    payload: {
      new_day: string;
      arrival_preference: "morning" | "afternoon";
      customer_agreed: boolean;
      reason: string;
      expected_source_revision: number;
      expected_target_revision: number;
    },
    idempotencyKey: string
  ) =>
    requestJson<Record<string, unknown>>(`/api/v1/bookings/${bookingId}/reschedule`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    }),

  cancelRequest: (requestId: string, expectedRevision: number, reason: string, idempotencyKey: string) =>
    requestJson<{ promoted_waitlist: { request_id: string; booking_id: string }[] }>(`/api/v1/requests/${requestId}/cancel`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ expected_revision: expectedRevision, reason }),
    }),

  getWeeklyRoster: () => requestJson<{ days: WeeklyRosterDay[] }>("/api/v1/roster/weekly"),

  putWeeklyRoster: (days: Array<Omit<WeeklyRosterDay, "label">>) =>
    requestJson<Record<string, unknown>>("/api/v1/roster/weekly", {
      method: "PUT",
      body: JSON.stringify({ days }),
    }),

  putRosterOverride: (day: string, headcount: number, reason: string, expectedRevision: number) =>
    requestJson<{ at_risk_bookings: { booking_id: string }[] }>(`/api/v1/warehouses/${day}/roster-override`, {
      method: "PUT",
      body: JSON.stringify({ headcount, reason, expected_revision: expectedRevision }),
    }),

  deleteRosterOverride: (day: string) =>
    requestJson<{ headcount: number }>(`/api/v1/warehouses/${day}/roster-override`, {
      method: "DELETE",
    }),

  recordAttendance: (
    day: string,
    payload: { regular_present: number; regular_absent: number; reserves_offered: number; reason: string }
  ) =>
    requestJson<Record<string, unknown>>(`/api/v1/warehouses/${day}/attendance`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  applyStaffingOverride: (
    day: string,
    payload: { approved_workers: number; reason: string; expected_revision: number }
  ) =>
    requestJson<Record<string, unknown>>(`/api/v1/warehouses/${day}/staffing-override`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getOutlook: () => requestJson<OutlookResponse>("/api/v1/outlook"),

  getCustomerMatches: () => requestJson<CustomerMatchResponse>("/api/v1/customer-matches"),

  decideCustomerMatch: (
    reviewId: string,
    payload: {
      action: "link_existing" | "create_new" | "mark_unresolved" | "correct_link";
      customer_id?: string | null;
      new_display_name?: string | null;
      approve_alias: boolean;
      reason: string;
    }
  ) =>
    requestJson<Record<string, unknown>>(`/api/v1/customer-matches/${reviewId}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getSystemStatus: () => requestJson<SystemStatusResponse>("/api/v1/system/status"),

  createBackup: () =>
    requestJson<{ backup_path: string; sha256: string; size_bytes: number; created_at: string }>(
      "/api/v1/system/backup",
      { method: "POST" }
    ),

  uploadHistoryFile: async (file: File) => {
    const buf = await file.arrayBuffer();
    return requestJson<{
      status: string;
      forecasts_published?: Array<{ target_month: string; history_months: number }>;
      result?: { summary?: { counts?: Record<string, number> } };
      archived_path?: string;
    }>("/api/v1/system/import-history-upload", {
      method: "POST",
      headers: { "X-Filename": file.name },
      body: new Uint8Array(buf),
    });
  },

  refreshForecast: () =>
    requestJson<{ published: Array<{ target_month: string }>; change_version: number }>(
      "/api/v1/system/refresh-forecast",
      { method: "POST" }
    ),

  shutdownApp: () => requestJson<{ status: string }>("/api/v1/system/shutdown", { method: "POST" }),
};
