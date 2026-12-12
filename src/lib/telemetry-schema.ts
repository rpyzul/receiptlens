import { z } from 'zod';

export const PRODUCT_EVENTS = [
  'sample_loaded',
  'scan_completed',
  'scan_failed',
  'auth_gate_triggered',
  'expense_saved',
  'expense_deleted',
  'client_error',
] as const;

export type ProductEventName = (typeof PRODUCT_EVENTS)[number];

export const TelemetryPropsSchema = z
  .record(
    z.string().max(40),
    z.union([z.string().max(120), z.number().finite(), z.boolean()]),
  )
  .default({})
  .refine((val) => Object.keys(val).length <= 12, {
    message: 'Maximum 12 properties allowed.',
  });

export const TelemetryPayloadSchema = z.object({
  event: z.enum(PRODUCT_EVENTS),
  path: z.string().trim().max(120).optional(),
  props: TelemetryPropsSchema.optional(),
  errorMessage: z.string().trim().max(300).optional(),
  digest: z.string().trim().max(80).optional(),
});

export type TelemetryPayload = z.infer<typeof TelemetryPayloadSchema>;
