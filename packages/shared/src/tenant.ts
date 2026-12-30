import { z } from 'zod';
import { permissionKeys, scopes } from './permissions.js';
import { emailSchema } from './auth.js';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const reservedSlugs = new Set([
  'admin',
  'api',
  'auth',
  'billing',
  'help',
  'internal',
  'login',
  'new',
  'root',
  'settings',
  'support',
  'system',
  'www',
]);
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .refine((slug) => !reservedSlugs.has(slug), 'Reserved slug');
export const organizationSettingsSchema = z.strictObject({
  timezone: z.string().min(3).max(64).optional(),
  locale: z.string().min(2).max(16).optional(),
});
export const createOrganizationSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  settings: organizationSettingsSchema.optional(),
});
export const updateOrganizationSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    settings: organizationSettingsSchema.optional(),
  })
  .refine((value) => value.name !== undefined || value.settings !== undefined);
export const switchOrganizationSchema = z.strictObject({
  organizationId: objectIdSchema,
});
export const roleIdSchema = z.strictObject({ roleId: objectIdSchema });
export const grantsSchema = z.partialRecord(
  z.enum(
    permissionKeys as [
      (typeof permissionKeys)[number],
      ...(typeof permissionKeys)[number][],
    ],
  ),
  z.enum(scopes),
);
export const createRoleSchema = z.strictObject({
  name: z.string().trim().min(2).max(80),
  rank: z.number().int().min(1).max(599),
  grants: grantsSchema,
});
export const updateRoleSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    rank: z.number().int().min(1).max(599).optional(),
    grants: grantsSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const opaqueCursorSchema = z
  .string()
  .regex(/^[a-f\d]{24}\.[A-Za-z\d_-]{43}$/i);
export const cursorQuerySchema = z.strictObject({
  cursor: opaqueCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const organizationSchema = z.object({
  id: objectIdSchema,
  name: z.string(),
  slug: z.string(),
  branding: z.object({
    logoUrl: z.string().nullable(),
    primaryColor: z.string().nullable(),
  }),
  settings: organizationSettingsSchema.optional(),
});
export const roleSchema = z.object({
  id: objectIdSchema,
  name: z.string(),
  rank: z.number(),
  builtInKey: z.string().nullable(),
  grants: grantsSchema,
});
export const createOrganizationResponseSchema = z.object({
  data: z.object({
    organization: organizationSchema,
    membership: z.object({ role: z.literal('Owner') }),
  }),
  meta: z.null(),
  error: z.null(),
});
export const currentOrganizationResponseSchema = z.object({
  data: z.object({
    organization: organizationSchema,
    membership: z.object({ roleId: objectIdSchema }),
    role: roleSchema,
  }),
  meta: z.null(),
  error: z.null(),
});
export const updateOrganizationResponseSchema = z.object({
  data: z.object({ organization: organizationSchema }),
  meta: z.null(),
  error: z.null(),
});
export const organizationListResponseSchema = z.object({
  data: z.object({
    items: z.array(organizationSchema),
    nextCursor: opaqueCursorSchema.nullable(),
  }),
  meta: z.null(),
  error: z.null(),
});
export const switchOrganizationResponseSchema = z.object({
  data: z.object({
    activeOrganizationId: objectIdSchema,
    organization: organizationSchema,
  }),
  meta: z.null(),
  error: z.null(),
});
export const roleResponseSchema = z.object({
  data: z.object({ role: roleSchema }),
  meta: z.null(),
  error: z.null(),
});
export const roleListResponseSchema = z.object({
  data: z.object({
    items: z.array(roleSchema),
    nextCursor: opaqueCursorSchema.nullable(),
  }),
  meta: z.null(),
  error: z.null(),
});
export const deletedRoleResponseSchema = z.object({
  data: z.object({ deleted: z.literal(true) }),
  meta: z.null(),
  error: z.null(),
});

export const memberIdSchema = z.strictObject({ memberId: objectIdSchema });
export const emptyMutationSchema = z.strictObject({}).default({});
export const invitationIdSchema = z.strictObject({
  invitationId: objectIdSchema,
});
export const transferIdSchema = z.strictObject({ transferId: objectIdSchema });
export const createInvitationSchema = z
  .strictObject({
    email: emailSchema,
    roleId: objectIdSchema,
    departmentId: objectIdSchema.optional(),
    teamId: objectIdSchema.optional(),
  })
  .refine((value) => !(value.departmentId && value.teamId));
export const acceptInvitationSchema = z.strictObject({
  token: z.string().max(128),
});
export const changeMemberRoleSchema = z.strictObject({
  roleId: objectIdSchema,
});
export const createOwnershipTransferSchema = z.strictObject({
  memberId: objectIdSchema,
  password: z.string().min(1),
});
export const confirmOwnershipTransferSchema = z.strictObject({
  password: z.string().min(1),
});

const peopleEnvelope = <T extends z.ZodType>(data: T) =>
  z.object({ data, meta: z.null(), error: z.null() });
export const memberSchema = z.object({
  id: objectIdSchema,
  name: z.string(),
  role: z.string(),
  roleId: objectIdSchema,
  status: z.enum(['active', 'deactivated']),
  email: emailSchema.optional(),
});
export const memberDirectorySchema = z.object({
  id: objectIdSchema,
  name: z.string(),
  avatar: z.string().nullable(),
});
export const memberListResponseSchema = peopleEnvelope(
  z.object({
    items: z.array(memberDirectorySchema),
    nextCursor: opaqueCursorSchema.nullable(),
  }),
);
export const memberResponseSchema = peopleEnvelope(
  z.object({ member: memberSchema }),
);
export const changedMemberResponseSchema = peopleEnvelope(
  z.object({ changed: z.boolean() }),
);
export const leftOrganizationResponseSchema = peopleEnvelope(
  z.object({ left: z.literal(true) }),
);
export const invitationSchema = z.object({
  id: objectIdSchema,
  roleId: objectIdSchema,
  state: z.enum(['pending', 'accepted', 'revoked', 'expired']),
  deliveryStatus: z.enum(['pending', 'sent', 'failed']),
  lastDeliveryAttemptAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
});
export const invitationListResponseSchema = peopleEnvelope(
  z.object({
    items: z.array(invitationSchema),
    nextCursor: opaqueCursorSchema.nullable(),
  }),
);
export const createdInvitationResponseSchema = peopleEnvelope(
  z.object({ accepted: z.literal(true), invitationId: objectIdSchema }),
);
export const acceptedInvitationResponseSchema = peopleEnvelope(
  z.object({ accepted: z.literal(true) }),
);
export const createdTransferResponseSchema = peopleEnvelope(
  z.object({ id: objectIdSchema, expiresAt: z.iso.datetime() }),
);
export const finishedTransferResponseSchema = peopleEnvelope(
  z.object({ state: z.enum(['accepted', 'cancelled', 'declined']) }),
);
