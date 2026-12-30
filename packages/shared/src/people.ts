import { z } from 'zod';
import { objectIdSchema, opaqueCursorSchema, memberSchema } from './tenant.js';

const name = z.string().trim().min(2).max(80);
export const departmentIdSchema = z.strictObject({
  departmentId: objectIdSchema,
});
export const teamIdSchema = z.strictObject({ teamId: objectIdSchema });
export const teamMemberIdSchema = z.strictObject({
  teamId: objectIdSchema,
  memberId: objectIdSchema,
});
export const leaveIdSchema = z.strictObject({ leaveId: objectIdSchema });
export const createDepartmentSchema = z.strictObject({
  name,
  managerId: objectIdSchema.nullable().optional(),
});
export const updateDepartmentSchema = z
  .strictObject({
    name: name.optional(),
    managerId: objectIdSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const createTeamSchema = z.strictObject({
  departmentId: objectIdSchema,
  name,
  leadId: objectIdSchema.nullable().optional(),
});
export const updateTeamSchema = z
  .strictObject({
    name: name.optional(),
    leadId: objectIdSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const addTeamMemberSchema = z.strictObject({ memberId: objectIdSchema });
export const changeMemberDepartmentSchema = z.strictObject({
  departmentId: objectIdSchema.nullable(),
});
export const ianaTimezoneSchema = z
  .string()
  .min(3)
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid IANA timezone');
const interval = z
  .strictObject({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .refine((value) => value.startMinute < value.endMinute);
export const updateProfileSchema = z
  .strictObject({
    timezone: ianaTimezoneSchema.optional(),
    availability: z.enum(['available', 'busy', 'away', 'on_leave']).optional(),
    workingHours: z.array(interval).max(21).optional(),
  })
  .superRefine((value, ctx) => {
    if (!Object.keys(value).length)
      ctx.addIssue({ code: 'custom', message: 'No changes' });
    const slots = [...(value.workingHours ?? [])].sort(
      (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute,
    );
    for (let i = 1; i < slots.length; i++)
      if (
        slots[i]!.weekday === slots[i - 1]!.weekday &&
        slots[i]!.startMinute < slots[i - 1]!.endMinute
      )
        ctx.addIssue({
          code: 'custom',
          path: ['workingHours'],
          message: 'Working hours overlap',
        });
  });
const dateOnly = z.iso.date().refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
});
export const createLeaveSchema = z
  .strictObject({ startDate: dateOnly, endDate: dateOnly })
  .refine(
    (value) => value.startDate <= value.endDate,
    'End date precedes start date',
  );
export const emptyDecisionSchema = z.strictObject({}).default({});

const envelope = <T extends z.ZodType>(data: T) =>
  z.object({ data, meta: z.null(), error: z.null() });
const page = <T extends z.ZodType>(item: T) =>
  envelope(
    z.object({
      items: z.array(item),
      nextCursor: opaqueCursorSchema.nullable(),
    }),
  );
export const scopedMemberListResponseSchema = page(memberSchema);
export const departmentResponseItemSchema = z.object({
  id: objectIdSchema,
  name: z.string(),
  managerId: objectIdSchema.nullable(),
});
export const departmentResponseSchema = envelope(
  z.object({ department: departmentResponseItemSchema }),
);
export const departmentListResponseSchema = page(departmentResponseItemSchema);
export const teamResponseItemSchema = z.object({
  id: objectIdSchema,
  departmentId: objectIdSchema,
  name: z.string(),
  leadId: objectIdSchema.nullable(),
  memberIds: z.array(objectIdSchema),
});
export const teamResponseSchema = envelope(
  z.object({ team: teamResponseItemSchema }),
);
export const teamListResponseSchema = page(teamResponseItemSchema);
export const deletedStructureResponseSchema = envelope(
  z.object({ deleted: z.literal(true) }),
);
export const changedStructureResponseSchema = envelope(
  z.object({ changed: z.boolean() }),
);
export const profileResponseSchema = envelope(
  z.object({
    profile: z.object({
      timezone: ianaTimezoneSchema,
      availability: z.enum(['available', 'busy', 'away', 'on_leave']),
      workingHours: z.array(interval),
    }),
  }),
);
export const leaveResponseItemSchema = z.object({
  id: objectIdSchema,
  userId: objectIdSchema,
  startDate: dateOnly,
  endDate: dateOnly,
  timezone: ianaTimezoneSchema,
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
});
export const leaveResponseSchema = envelope(
  z.object({ leave: leaveResponseItemSchema }),
);
export const leaveListResponseSchema = page(leaveResponseItemSchema);
export const leaveDecisionResponseSchema = envelope(
  z.object({ status: z.enum(['approved', 'rejected', 'cancelled']) }),
);
