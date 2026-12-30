import mongoose, { Schema } from 'mongoose';
import { roleKeys } from '@kaaryasthan/shared';

const base = { timestamps: true, strict: true } as const;
const organizationSchema = new Schema(
  {
    slug: { type: String, required: true },
    name: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    settings: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      locale: { type: String, default: 'en-IN' },
    },
    branding: {
      logoUrl: { type: String, default: null },
      primaryColor: { type: String, default: null },
    },
    deletedAt: { type: Date, default: null },
  },
  base,
);
organizationSchema.index(
  { slug: 1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: 'null' } } },
);
organizationSchema.index({ ownerId: 1, deletedAt: 1 });

const membershipSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    roleId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['active', 'deactivated'], required: true },
    joinedAt: { type: Date, required: true },
    scopeGrants: { type: Schema.Types.Mixed, default: {} },
    isOwner: { type: Boolean, default: false },
    authorityVersion: { type: Number, default: 0 },
    departmentId: { type: Schema.Types.ObjectId, default: null },
  },
  base,
);
membershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
membershipSchema.index(
  { organizationId: 1 },
  { unique: true, partialFilterExpression: { isOwner: true } },
);
membershipSchema.index({ organizationId: 1, roleId: 1, status: 1 });
membershipSchema.index({ organizationId: 1, status: 1, _id: 1 });
membershipSchema.index({ userId: 1, status: 1, organizationId: 1 });
membershipSchema.index({ userId: 1, status: 1, _id: 1 });
membershipSchema.index({
  organizationId: 1,
  departmentId: 1,
  status: 1,
  _id: 1,
});

const roleSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    nameCanonical: { type: String, required: true },
    builtInKey: { type: String, enum: roleKeys, default: null },
    rank: { type: Number, required: true },
    grants: { type: Schema.Types.Mixed, default: undefined },
    creatorId: { type: Schema.Types.ObjectId, default: null },
    creatorCeiling: { type: Schema.Types.Mixed, default: undefined },
    creatorRankCeiling: { type: Number, default: null },
    deletedAt: { type: Date, default: null },
  },
  base,
);
roleSchema.index(
  { organizationId: 1, nameCanonical: 1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: 'null' } } },
);
roleSchema.index({ organizationId: 1, rank: 1, deletedAt: 1 });

const invitationSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    inviterId: { type: Schema.Types.ObjectId, required: true },
    emailLookupHmac: { type: String, required: true },
    emailEncrypted: {
      keyVersion: { type: Number, required: true },
      value: { type: String, required: true },
    },
    roleId: { type: Schema.Types.ObjectId, required: true },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    teamId: { type: Schema.Types.ObjectId, default: null },
    tokenPrefix: { type: String, required: true },
    tokenHmac: { type: String, required: true },
    keyVersion: { type: Number, required: true },
    state: {
      type: String,
      enum: ['pending', 'accepted', 'revoked', 'expired'],
      required: true,
    },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
    lastSentAt: { type: Date, default: null },
    resendDay: { type: String, default: null },
    resendCount: { type: Number, default: 0 },
    deliveryStatus: {
      type: String,
      enum: ['pending', 'sent', 'failed'],
      default: 'pending',
    },
    lastDeliveryAttemptAt: { type: Date, default: null },
  },
  base,
);
invitationSchema.index({ organizationId: 1, tokenPrefix: 1 }, { unique: true });
invitationSchema.index(
  { organizationId: 1, emailLookupHmac: 1 },
  { unique: true, partialFilterExpression: { state: 'pending' } },
);
invitationSchema.index({ organizationId: 1, _id: 1 });
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const lookupRouteSchema = new Schema(
  {
    kind: { type: String, required: true },
    tokenPrefix: { type: String, required: true },
    organizationId: { type: Schema.Types.ObjectId, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    state: { type: String, enum: ['active', 'inactive'], required: true },
    expiresAt: { type: Date, required: true },
  },
  base,
);
lookupRouteSchema.index(
  { kind: 1, tokenPrefix: 1 },
  { unique: true, partialFilterExpression: { state: 'active' } },
);
lookupRouteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const ownershipTransferSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    initiatorId: { type: Schema.Types.ObjectId, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    state: {
      type: String,
      enum: ['pending', 'accepted', 'cancelled', 'declined', 'expired'],
      required: true,
    },
    expiresAt: { type: Date, required: true },
  },
  base,
);
ownershipTransferSchema.index(
  { organizationId: 1 },
  { unique: true, partialFilterExpression: { state: 'pending' } },
);
ownershipTransferSchema.index({ organizationId: 1, _id: 1 });

const departmentSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    nameCanonical: { type: String, required: true },
    managerId: { type: Schema.Types.ObjectId, default: null },
    authorityVersion: { type: Number, default: 0 },
    deletedAt: { type: Date, default: null },
  },
  base,
);
departmentSchema.index(
  { organizationId: 1, nameCanonical: 1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: 'null' } } },
);
departmentSchema.index({ organizationId: 1, managerId: 1, deletedAt: 1 });
departmentSchema.index({ organizationId: 1, deletedAt: 1, _id: 1 });

const teamSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    departmentId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    nameCanonical: { type: String, required: true },
    leadId: { type: Schema.Types.ObjectId, default: null },
    memberIds: { type: [Schema.Types.ObjectId], default: [] },
    deletedAt: { type: Date, default: null },
  },
  base,
);
teamSchema.index(
  { organizationId: 1, departmentId: 1, nameCanonical: 1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: 'null' } } },
);
teamSchema.index({ organizationId: 1, departmentId: 1, deletedAt: 1, _id: 1 });
teamSchema.index({ organizationId: 1, leadId: 1, deletedAt: 1 });
teamSchema.index({ organizationId: 1, memberIds: 1, deletedAt: 1 });

const profileSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    timezone: { type: String, default: null },
    availability: {
      type: String,
      enum: ['available', 'busy', 'away', 'on_leave'],
      default: 'available',
    },
    workingHours: {
      type: [{ weekday: Number, startMinute: Number, endMinute: Number }],
      default: [],
    },
  },
  base,
);
profileSchema.index({ organizationId: 1, userId: 1 }, { unique: true });

const leaveSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    timezone: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'cancelled'],
      required: true,
    },
    decidedBy: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, default: null },
  },
  base,
);
leaveSchema.index({ organizationId: 1, userId: 1, status: 1, startDate: 1 });
leaveSchema.index({ organizationId: 1, userId: 1, _id: 1 });
leaveSchema.index({ organizationId: 1, status: 1, _id: 1 });

const auditSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    actorId: { type: Schema.Types.ObjectId, required: true },
    event: { type: String, required: true },
    subjectId: { type: Schema.Types.ObjectId, default: null },
    outcome: { type: String, required: true },
    requestId: { type: String },
    occurredAt: { type: Date, required: true },
  },
  base,
);
auditSchema.index({ organizationId: 1, occurredAt: -1 });
auditSchema.index({ organizationId: 1, subjectId: 1, occurredAt: -1 });

const systemAuditSchema = new Schema(
  {
    systemRunId: { type: String },
    purpose: { type: String },
    targetCollection: { type: String },
    principalType: { type: String, required: true },
    event: { type: String, required: true },
    outcome: { type: String, required: true },
    reasonCode: { type: String },
    requestId: { type: String },
    occurredAt: { type: Date, required: true },
    throttleKey: { type: String, default: null },
  },
  base,
);
systemAuditSchema.index({ systemRunId: 1, occurredAt: -1 });
systemAuditSchema.index({ occurredAt: -1 });
systemAuditSchema.index(
  { throttleKey: 1 },
  {
    unique: true,
    partialFilterExpression: { throttleKey: { $type: 'string' } },
  },
);

const systemReceiptSchema = new Schema(
  {
    nonceHmac: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  base,
);
systemReceiptSchema.index({ nonceHmac: 1 }, { unique: true });
systemReceiptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

type OrganizationDoc = mongoose.InferSchemaType<typeof organizationSchema>;
type MembershipDoc = mongoose.InferSchemaType<typeof membershipSchema>;
type RoleDoc = mongoose.InferSchemaType<typeof roleSchema>;
type InvitationDoc = mongoose.InferSchemaType<typeof invitationSchema>;
type LookupRouteDoc = mongoose.InferSchemaType<typeof lookupRouteSchema>;
type OwnershipTransferDoc = mongoose.InferSchemaType<
  typeof ownershipTransferSchema
>;
type DepartmentDoc = mongoose.InferSchemaType<typeof departmentSchema>;
type TeamDoc = mongoose.InferSchemaType<typeof teamSchema>;
type ProfileDoc = mongoose.InferSchemaType<typeof profileSchema>;
type LeaveDoc = mongoose.InferSchemaType<typeof leaveSchema>;
type TenantAuditDoc = mongoose.InferSchemaType<typeof auditSchema>;
type SystemAuditDoc = mongoose.InferSchemaType<typeof systemAuditSchema>;
type SystemReceiptDoc = mongoose.InferSchemaType<typeof systemReceiptSchema>;
export const Organization =
  (mongoose.models.Organization as
    mongoose.Model<OrganizationDoc> | undefined) ??
  mongoose.model<OrganizationDoc>(
    'Organization',
    organizationSchema,
    'organizations',
  );
export const Membership =
  (mongoose.models.Membership as mongoose.Model<MembershipDoc> | undefined) ??
  mongoose.model<MembershipDoc>('Membership', membershipSchema, 'memberships');
export const Role =
  (mongoose.models.Role as mongoose.Model<RoleDoc> | undefined) ??
  mongoose.model<RoleDoc>('Role', roleSchema, 'roles');
export const Invitation =
  (mongoose.models.Invitation as mongoose.Model<InvitationDoc> | undefined) ??
  mongoose.model<InvitationDoc>('Invitation', invitationSchema, 'invitations');
export const LookupRoute =
  (mongoose.models.LookupRoute as mongoose.Model<LookupRouteDoc> | undefined) ??
  mongoose.model<LookupRouteDoc>(
    'LookupRoute',
    lookupRouteSchema,
    'lookupRoutes',
  );
export const OwnershipTransfer =
  (mongoose.models.OwnershipTransfer as
    mongoose.Model<OwnershipTransferDoc> | undefined) ??
  mongoose.model<OwnershipTransferDoc>(
    'OwnershipTransfer',
    ownershipTransferSchema,
    'ownershipTransfers',
  );
export const Department =
  (mongoose.models.Department as mongoose.Model<DepartmentDoc> | undefined) ??
  mongoose.model<DepartmentDoc>('Department', departmentSchema, 'departments');
export const Team =
  (mongoose.models.Team as mongoose.Model<TeamDoc> | undefined) ??
  mongoose.model<TeamDoc>('Team', teamSchema, 'teams');
export const MemberProfile =
  (mongoose.models.MemberProfile as mongoose.Model<ProfileDoc> | undefined) ??
  mongoose.model<ProfileDoc>('MemberProfile', profileSchema, 'memberProfiles');
export const Leave =
  (mongoose.models.Leave as mongoose.Model<LeaveDoc> | undefined) ??
  mongoose.model<LeaveDoc>('Leave', leaveSchema, 'leave');
export const TenantAudit =
  (mongoose.models.TenantAudit as mongoose.Model<TenantAuditDoc> | undefined) ??
  mongoose.model<TenantAuditDoc>('TenantAudit', auditSchema, 'auditLogs');
export const SystemAudit =
  (mongoose.models.SystemAudit as mongoose.Model<SystemAuditDoc> | undefined) ??
  mongoose.model<SystemAuditDoc>(
    'SystemAudit',
    systemAuditSchema,
    'systemAuditLogs',
  );
export const SystemReceipt =
  (mongoose.models.SystemReceipt as
    mongoose.Model<SystemReceiptDoc> | undefined) ??
  mongoose.model<SystemReceiptDoc>(
    'SystemReceipt',
    systemReceiptSchema,
    'systemReceipts',
  );
