import { z } from "zod";

export const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const PHONE_MY_REGEX = /^\+60[0-9\-\s]{7,14}$/;

export type CargoType = "palletised" | "loose";
export type VehicleFormat = "20ft" | "40ft" | "40ft_high_cube" | "truck_lorry";
export type VehicleType = "container" | "lorry";
export type ArrivalPreference = "not_sure" | "morning" | "afternoon";

export function vehicleTypeForFormat(fmt: VehicleFormat): VehicleType {
  return fmt === "truck_lorry" ? "lorry" : "container";
}

export function expectedUnitForCargo(cargo: CargoType): "pallets" | "cartons" {
  return cargo === "palletised" ? "pallets" : "cartons";
}

export const BookingFormSchema = z
  .object({
    requested_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an available unloading date."),
    cargo_type: z.enum(["palletised", "loose"]),
    vehicle_format: z.enum(["20ft", "40ft", "40ft_high_cube", "truck_lorry"]),
    arrival_preference: z.enum(["not_sure", "morning", "afternoon"]),
    reference: z.string().trim().min(1, "Enter your inbound order reference.").max(120),
    oms_declared: z.literal(true, {
      errorMap: () => ({ message: "Confirm that this reference matches your OMS inbound record." }),
    }),
    client_name: z.string().trim().min(1, "Enter the client (cargo owner) company name.").max(200),
    phone: z
      .string()
      .trim()
      .regex(PHONE_MY_REGEX, "Use a valid Malaysia phone number starting with +60.")
      .refine((value) => /^\d{9,14}$/.test(value.replace(/\D/g, "")), "Check the number of digits."),
    email: z.string().trim().regex(EMAIL_REGEX, "Enter a valid confirmation email address."),
    additional_emails_raw: z.string().default("").transform(
      (value) => value.split(",").map((email) => email.trim()).filter(Boolean)
    ),
    haulier: z.string().max(120).default(""),
    lorry_plate: z.string().max(40).default(""),
    driver_name: z.string().max(120).default(""),
    sku_count: z.string().default(""),
    mixed_load: z.enum(["yes", "no", "unknown"]).default("unknown"),
    special_handling: z.boolean().default(false),
    urgent: z.boolean().default(false),
    estimated_quantity: z.string().default(""),
    notes: z.string().max(500).default(""),
  })
  .superRefine((val, ctx) => {
    const extras = val.additional_emails_raw;
    if (extras.length > 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["additional_emails_raw"],
        message: "At most 5 additional recipient email addresses are permitted.",
      });
    }
    for (const addr of extras) {
      if (!EMAIL_REGEX.test(addr)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["additional_emails_raw"],
          message: `Invalid additional email address: ${addr}`,
        });
        break;
      }
    }
    if (val.estimated_quantity.trim() !== "") {
      const n = Number(val.estimated_quantity);
      if (!Number.isInteger(n) || n < 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["estimated_quantity"],
          message: "Estimated quantity must be a whole number (0 or greater).",
        });
      }
    }
    if (val.sku_count.trim() !== "") {
      const s = Number(val.sku_count);
      if (!Number.isInteger(s) || s < 1 || s > 100000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sku_count"],
          message: "SKU count must be a positive whole number.",
        });
      }
    }
  })
  .transform(({ additional_emails_raw, ...fields }) => {
    const quantity = fields.estimated_quantity.trim() ? Number(fields.estimated_quantity) : null;
    return {
      ...fields,
      direction: "inbound" as const,
      vehicle_type: vehicleTypeForFormat(fields.vehicle_format),
      additional_emails: additional_emails_raw,
      haulier: fields.haulier.trim(),
      lorry_plate: fields.lorry_plate.trim(),
      driver_name: fields.driver_name.trim(),
      sku_count: fields.sku_count.trim() ? Number(fields.sku_count) : null,
      estimated_quantity: quantity,
      estimated_unit: quantity === null ? null : expectedUnitForCargo(fields.cargo_type),
      notes: fields.notes.trim(),
    };
  });

export type BookingPayload = z.output<typeof BookingFormSchema>;

export interface AvailabilityDay {
  day: string;
  state: "available" | "full" | "closed" | "past" | "today" | "unverified";
  places_left: number;
  notice_surcharge_pct: number;
  revision: number;
}

export interface MonthAvailabilityResponse {
  month: string;
  as_of: string;
  business_day: string;
  availability_version: number;
  vehicle_type: VehicleType;
  vehicle_format: VehicleFormat;
  cargo_type: CargoType;
  arrival_preference: ArrivalPreference;
  daily_limit: number;
  days: AvailabilityDay[];
  next_available_dates: Array<{ day: string; places_left: number; notice_surcharge_pct: number }>;
}

export interface BookingConfirmationResponse {
  booking_id: string;
  request_id: string;
  reference: string;
  oms_status: string;
  accepted_day: string;
  arrival_preference: ArrivalPreference;
  vehicle_type: VehicleType;
  vehicle_format: VehicleFormat;
  cargo_type: CargoType;
  estimated_quantity: number | null;
  estimated_unit: "cartons" | "pallets" | null;
  notice_surcharge_pct: number;
  status: string;
  revision: number;
  change_version: number;
  confirmation_preview: {
    notice_id: string;
    status: string;
    recipient: string;
    message: string;
  };
}

export interface RuntimeChangesResponse {
  as_of: string;
  business_day: string;
  timezone: string;
  change_version: number;
  last_change_reason: string;
  last_refresh: Record<string, unknown> | null;
  opening_status: {
    day: string;
    status: string;
    policy?: string;
    applied_total?: number;
    reserves_called?: number;
    gaps?: string[];
    late_refresh_minutes?: number;
    actual_refresh_at?: string;
  } | null;
  clock_anomalies: Array<Record<string, unknown>>;
  staffing_gaps: Array<{ day?: string; kind: string; late_minutes?: number; actual_refresh_at?: string }>;
  history_coverage: { first_month?: string; last_month?: string } | null;
  history_coverage_ended: boolean;
}

export interface RescheduleAlternative {
  day: string;
  arrival_preference: "morning" | "afternoon";
  places_left: number;
  revision: number;
  notice_surcharge_pct: number;
}

export interface ShiftOrder {
  booking_id: string;
  request_id: string;
  reference: string;
  client_name: string;
  customer_id: string | null;
  vehicle_type: VehicleType;
  vehicle_format: VehicleFormat;
  cargo_type: CargoType;
  arrival_preference: ArrivalPreference;
  eta: string | null;
  urgent: boolean;
  estimated_quantity: number | null;
  estimated_unit: "cartons" | "pallets" | null;
  actual_quantity: number | null;
  actual_unit: "cartons" | "pallets" | null;
  stage: "expected" | "arrived" | "checking_putaway" | "completed";
  arrived_at: string | null;
  unloading_finished_at: string | null;
  stock_visible_at: string | null;
  roster_estimate: Array<{
    stage: "unloading" | "post_unload";
    workers: number;
    start_at: string;
    finish_at: string;
  }>;
  permitted_actions: Array<"arrived" | "completed" | "reschedule" | "cancelled">;
  next_complete_stage: "unloading_finish" | "stock_visible" | null;
  at_risk: {
    booking_id: string;
    reason: string;
    earliest_alternative: RescheduleAlternative | null;
    alternatives: RescheduleAlternative[];
  } | null;
}

export interface ShiftWorkResponse {
  day: string;
  as_of: string;
  business_day: string;
  revision: number;
  change_version: number;
  roster: { headcount: number; source: string; shift_minutes: number };
  attendance: { regular_present: number; regular_absent: number; reserves_offered: number };
  opening_status: RuntimeChangesResponse["opening_status"];
  orders: ShiftOrder[];
  at_risk_count: number;
  staffing_decisions: Array<{
    phase: string;
    revision: number;
    cap: number;
    recommended: number | null;
    applied: number;
    final: number | null;
    absent: number | null;
    offered: number | null;
    policy: string;
    reason: string;
    recorded_at: string;
  }>;
}

export interface WeeklyRosterDay {
  weekday: number;
  label?: string;
  headcount: number;
  shift_start: string;
  shift_end: string;
  closed: boolean;
}

export interface OutlookResponse {
  as_of: string;
  outlook_version_id?: string | null;
  policy_prediction_summary?: {
    policy_available: boolean;
    policy_active: boolean;
    policy_label: string;
    checkpoint_sha256?: string | null;
    history_months: number;
    has_operations_log: boolean;
  };
  next_seven_days: {
    window_start: string;
    window_end: string;
    history_months: number;
    fallback_label: string;
    days: Array<{
      day: string;
      weekday: string;
      closed: boolean;
      confirmed_bookings: number;
      expected_additions: number;
      expected_total_arrivals: number;
      carried_backlog_orders: number;
      confirmed_workload_hours: number;
      expected_workload_hours: number;
      roster_cap: number;
      roster_source: string;
      workers_needed: number;
      shortfall: number;
      bay_conflict: boolean;
      peak_reason: string;
      estimate_mode: string;
      policy_source?: string;
      ppo_recommended_workers?: number;
      ppo_applied_workers?: number;
      ppo_reserve_if_1_absent?: number;
      safeguard_intervened?: boolean;
    }>;
  };
  next_month: {
    target_month: string;
    history_months: number;
    open_days: number;
    issue_label: string;
    uncertainty_supported: boolean;
    warehouse: {
      expected_containers: number;
      expected_lorries: number;
      expected_cartons: number;
      expected_pallets: number;
      reference_workload_hours: number;
      avg_daily_reference_hours: number;
      p10_hours: number;
      p50_hours: number;
      p90_hours: number;
      regime: string;
      staffing_pressure: string;
    };
    customers: Array<{
      customer_id: string;
      display_name: string;
      cold_start: boolean;
      history_months: number;
      delivery_likelihood: string;
      expected_containers: number;
      expected_lorries: number;
      stated_preference: {
        preferred_weekday: number | null;
        arrival_preference: string;
        typical_vehicle: string | null;
      };
      observed_pattern: {
        dominant_arrival_window: string;
        observed_arrivals: number;
      };
    }>;
  };
}

export interface CustomerMatchResponse {
  reviews: Array<{
    id: string;
    request_id: string;
    entered_name: string;
    normalized_name: string;
    status: string;
    previous_customer_id: string | null;
    resolved_customer_id: string | null;
    approved_alias: boolean;
    reason: string;
    reviewed_at: string | null;
    recorded_at: string;
  }>;
  customers: Array<{
    customer_id: string;
    segment: string;
    display_name: string;
  }>;
}

export interface SystemStatusResponse {
  app_name: string;
  instance_id: string | null;
  packaged: boolean;
  writes_enabled: boolean;
  can_shutdown: boolean;
  db_path: string;
  template_available: boolean;
  runtime: RuntimeChangesResponse;
  policy: {
    status: string;
    active: string;
    label: string;
    checkpoint_sha256?: string;
    protocol_sha256?: string;
    detail?: string;
  };
  solver: { name: string; status: string; detail?: string };
  forecast: { status: string; model?: string; target_month: string; cutoff?: string };
  imports: Array<{
    dataset_id: string;
    content_digest: string;
    source_name: string;
    status: string;
    imported_at: string;
    summary?: {
      counts?: Record<string, number>;
      coverage?: { first_month?: string; last_month?: string; months_covered?: number };
    };
  }>;
}
