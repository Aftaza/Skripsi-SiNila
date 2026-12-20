import { z } from "zod";

/**
 * Login form validation schema.
 */
export const loginSchema = z.object({
  email: z
    .string()
    .min(1, "Email is required")
    .email("Invalid email address"),
  password: z
    .string()
    .min(1, "Password is required")
    .min(6, "Password must be at least 6 characters"),
});

export type LoginFormData = z.infer<typeof loginSchema>;

/**
 * Feeding schedule entry validation.
 */
export const feedingScheduleSchema = z.object({
  time: z.string().regex(/^\d{2}:\d{2}$/, "Time must be in HH:mm format"),
  amount: z.number().min(0).max(100),
});

export type FeedingScheduleData = z.infer<typeof feedingScheduleSchema>;
