import mongoose from 'mongoose';
import { migrationTarget, safeMigrationError } from './migration-target.js';
import { connectToDatabase } from '../src/lib/db.js';
import {
  Membership,
  Organization,
  Role,
  TenantAudit,
  SystemAudit,
  SystemReceipt,
  Invitation,
  LookupRoute,
  OwnershipTransfer,
  Department,
  Team,
  MemberProfile,
  Leave,
} from '../src/modules/tenant/models.js';
import { Session, User } from '../src/modules/auth/models.js';

async function main() {
  const databaseName = migrationTarget(
    process.argv.slice(2),
    process.env.MONGODB_DB_NAME,
  );
  console.log(`Database name: ${databaseName}`);
  process.env.MONGODB_DB_NAME = databaseName;
  await connectToDatabase();
  await User.updateMany(
    { organizationsCreatedCount: mongoose.trusted({ $exists: false }) },
    { $set: { organizationsCreatedCount: 0 } },
  );
  for (const organization of await Organization.find({
    deletedAt: mongoose.trusted({ $type: 'null' }),
  })) {
    const ownerRole = await Role.findOne({
      organizationId: organization._id,
      builtInKey: 'Owner',
    });
    const owner =
      ownerRole &&
      (await Membership.findOne({
        organizationId: organization._id,
        userId: organization.ownerId,
        roleId: ownerRole._id,
        status: 'active',
      }));
    if (!owner)
      throw new Error(
        `Organization ${organization._id} has no active Owner membership`,
      );
    const others = await Membership.countDocuments({
      organizationId: organization._id,
      isOwner: true,
      _id: mongoose.trusted({ $ne: owner._id }),
    });
    if (others)
      throw new Error(
        `Organization ${organization._id} has conflicting Owner flags`,
      );
    await Membership.updateOne(
      { _id: owner._id, organizationId: organization._id },
      { $set: { isOwner: true } },
    );
  }
  for (const model of [
    Organization,
    Membership,
    Role,
    TenantAudit,
    SystemAudit,
    SystemReceipt,
    Invitation,
    LookupRoute,
    OwnershipTransfer,
    Department,
    Team,
    MemberProfile,
    Leave,
    Session,
  ]) {
    await model.createIndexes();
    const indexes = await model.collection.indexes();
    process.stdout.write(
      `${model.collection.collectionName}: ${indexes.map((index) => index.name).join(', ')}\n`,
    );
  }
  for (const [model, key, partialFilterExpression, filter] of [
    [
      Membership,
      { organizationId: 1 },
      { isOwner: true },
      { organizationId: new mongoose.Types.ObjectId(), isOwner: true },
    ],
    [
      Invitation,
      { organizationId: 1, emailLookupHmac: 1 },
      { state: 'pending' },
      {
        organizationId: new mongoose.Types.ObjectId(),
        emailLookupHmac: 'probe',
        state: 'pending',
      },
    ],
    [
      LookupRoute,
      { kind: 1, tokenPrefix: 1 },
      { state: 'active' },
      { kind: 'invitation', tokenPrefix: 'probe', state: 'active' },
    ],
    [
      OwnershipTransfer,
      { organizationId: 1 },
      { state: 'pending' },
      { organizationId: new mongoose.Types.ObjectId(), state: 'pending' },
    ],
  ] as const) {
    const indexes = await model.collection.indexes();
    const found = indexes.find(
      (index) =>
        index.unique &&
        JSON.stringify(index.key) === JSON.stringify(key) &&
        JSON.stringify(index.partialFilterExpression) ===
          JSON.stringify(partialFilterExpression),
    );
    if (!found)
      throw new Error(`${model.modelName} partial unique index missing`);
    const plan = await model.collection
      .find(filter)
      .hint(found.name!)
      .limit(1)
      .explain('executionStats');
    if (!JSON.stringify(plan.queryPlanner.winningPlan).includes('IXSCAN'))
      throw new Error(`${model.modelName} index explain failed`);
    process.stdout.write(`${model.modelName} index ${found.name}: IXSCAN\n`);
  }
  for (const [model, key, filter] of [
    [
      Membership,
      { organizationId: 1, status: 1, _id: 1 },
      { organizationId: new mongoose.Types.ObjectId(), status: 'active' },
    ],
    [
      Session,
      { userId: 1, activeOrganizationId: 1, revokedAt: 1 },
      {
        userId: new mongoose.Types.ObjectId(),
        activeOrganizationId: new mongoose.Types.ObjectId(),
        revokedAt: null,
      },
    ],
  ] as const) {
    const indexes = await model.collection.indexes();
    const found = indexes.find(
      (index) => JSON.stringify(index.key) === JSON.stringify(key),
    );
    if (!found) throw new Error(`${model.modelName} lookup index missing`);
    const plan = await model.collection
      .find(filter)
      .hint(found.name!)
      .limit(1)
      .explain('executionStats');
    if (!JSON.stringify(plan.queryPlanner.winningPlan).includes('IXSCAN'))
      throw new Error(`${model.modelName} lookup index explain failed`);
    process.stdout.write(`${model.modelName} index ${found.name}: IXSCAN\n`);
  }
  const membershipIndexes = await Membership.collection.indexes();
  const pendingLeaveLookupIndex = membershipIndexes.find(
    (index) =>
      JSON.stringify(index.key) ===
      JSON.stringify({ userId: 1, status: 1, organizationId: 1 }),
  );
  if (!pendingLeaveLookupIndex)
    throw new Error('Pending-leave membership lookup index missing');
  const pendingLeaveLookupPlan = await Membership.collection
    .find({
      userId: new mongoose.Types.ObjectId(),
      status: 'active',
      organizationId: new mongoose.Types.ObjectId(),
    })
    .hint(pendingLeaveLookupIndex.name!)
    .limit(1)
    .explain('executionStats');
  if (
    !JSON.stringify(pendingLeaveLookupPlan.queryPlanner.winningPlan).includes(
      'IXSCAN',
    )
  )
    throw new Error('Pending-leave membership lookup index explain failed');
  process.stdout.write(
    `${pendingLeaveLookupIndex.name}: pending-leave membership lookup IXSCAN\n`,
  );
  const myOrganizationsIndex = membershipIndexes.find(
    (index) =>
      JSON.stringify(index.key) ===
      JSON.stringify({ userId: 1, status: 1, _id: 1 }),
  );
  if (!myOrganizationsIndex)
    throw new Error('My-organizations cursor index missing');
  const myOrganizationsPlan = await Membership.collection
    .find({ userId: new mongoose.Types.ObjectId(), status: 'active' })
    .sort({ _id: 1 })
    .hint(myOrganizationsIndex.name!)
    .limit(51)
    .explain('executionStats');
  const myOrganizationsStages = JSON.stringify(
    myOrganizationsPlan.queryPlanner.winningPlan,
  );
  if (
    !myOrganizationsStages.includes('IXSCAN') ||
    myOrganizationsStages.includes('"stage":"SORT"')
  )
    throw new Error(
      'My-organizations cursor query did not use an ordered index scan',
    );
  process.stdout.write(
    `${myOrganizationsIndex.name}: ordered IXSCAN for my organizations\n`,
  );
  for (const [model, key, filter] of [
    [
      Organization,
      { slug: 1 },
      { slug: 'migration-probe', deletedAt: { $type: 'null' } },
    ],
    [
      Role,
      { organizationId: 1, nameCanonical: 1 },
      {
        organizationId: new mongoose.Types.ObjectId(),
        nameCanonical: 'migration-probe',
        deletedAt: { $type: 'null' },
      },
    ],
    [
      Department,
      { organizationId: 1, nameCanonical: 1 },
      {
        organizationId: new mongoose.Types.ObjectId(),
        nameCanonical: 'migration-probe',
        deletedAt: { $type: 'null' },
      },
    ],
    [
      Team,
      { organizationId: 1, departmentId: 1, nameCanonical: 1 },
      {
        organizationId: new mongoose.Types.ObjectId(),
        departmentId: new mongoose.Types.ObjectId(),
        nameCanonical: 'migration-probe',
        deletedAt: { $type: 'null' },
      },
    ],
  ] as const) {
    const indexes = await model.collection.indexes();
    const partial = indexes.find(
      (index) =>
        index.unique &&
        JSON.stringify(index.key) === JSON.stringify(key) &&
        JSON.stringify(index.partialFilterExpression) ===
          JSON.stringify({ deletedAt: { $type: 'null' } }),
    );
    if (!partial)
      throw new Error(`${model.modelName} active unique index missing`);
    const query = model.collection
      .find(filter)
      .hint(partial.name! as string)
      .limit(1);
    const plan = await query.explain('executionStats');
    if (!JSON.stringify(plan.queryPlanner.winningPlan).includes('IXSCAN'))
      throw new Error(`${model.modelName} active index was not used`);
    process.stdout.write(
      `${model.modelName} partial-index plan: ${JSON.stringify(plan.queryPlanner.winningPlan)}\n`,
    );
  }
}
main()
  .catch((error: unknown) => {
    process.stderr.write(safeMigrationError(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
