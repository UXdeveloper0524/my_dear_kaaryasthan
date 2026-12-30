import mongoose from 'mongoose';
import { tenantQuery } from '../src/modules/tenant/repository.js';

const temporaryName = 'kaaryasthan_explain_tmp';
if (process.env.MONGODB_DB_NAME !== 'kaaryasthan_dev')
  throw new Error('Explain requires the dev connection');
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');

const connection = await mongoose
  .createConnection(process.env.MONGODB_URI, {
    dbName: temporaryName,
    maxPoolSize: 5,
  })
  .asPromise();
const database = connection.db!;
let created = false;
try {
  const existing = await database
    .listCollections({}, { nameOnly: true })
    .toArray();
  if (existing.length) {
    if (
      existing.some(
        (collection) =>
          !['memberships', 'leave', 'teams'].includes(collection.name),
      )
    )
      throw new Error('Temporary database contains an unexpected collection');
    for (const collection of existing)
      await database.collection(collection.name).drop();
    process.stdout.write('Previous temporary collections dropped\n');
  }
  process.stdout.write(`Database name: ${temporaryName}\n`);
  const memberships = await database.createCollection('memberships');
  created = true;
  const leave = await database.createCollection('leave');
  const teams = await database.createCollection('teams');
  await memberships.createIndex({
    organizationId: 1,
    departmentId: 1,
    status: 1,
    _id: 1,
  });
  await memberships.createIndex({ userId: 1, status: 1, organizationId: 1 });
  await leave.createIndex({ organizationId: 1, status: 1, _id: 1 });
  await teams.createIndex({ organizationId: 1, memberIds: 1, deletedAt: 1 });
  const organizationId = new mongoose.Types.ObjectId();
  const departmentId = new mongoose.Types.ObjectId();
  const members = Array.from({ length: 5000 }, () => ({
    _id: new mongoose.Types.ObjectId(),
    organizationId,
    departmentId,
    userId: new mongoose.Types.ObjectId(),
    status: 'active',
  }));
  const teamId = new mongoose.Types.ObjectId();
  await teams.insertOne({
    _id: teamId,
    organizationId,
    departmentId,
    leadId: members[0]!._id,
    memberIds: members.slice(0, 500).map((row) => row._id),
    deletedAt: null,
  });
  for (let start = 0; start < members.length; start += 500) {
    const batch = members.slice(start, start + 500);
    await memberships.insertMany(batch);
    await leave.insertMany(
      batch.map((member) => ({
        organizationId,
        userId: member.userId,
        status: 'pending',
        startDate: '2027-02-01',
        endDate: '2027-02-02',
        timezone: 'Asia/Kolkata',
      })),
    );
  }
  const leaveCursor = (
    await leave
      .find({ organizationId, status: 'pending' })
      .sort({ _id: 1 })
      .limit(50)
      .toArray()
  ).at(-1)!._id;
  const teamLookup = [
    {
      $lookup: {
        from: 'teams',
        let: { membershipId: '$_id' },
        pipeline: [
          {
            $match: { organizationId, _id: { $in: [teamId] }, deletedAt: null },
          },
          { $match: { $expr: { $in: ['$$membershipId', '$memberIds'] } } },
          { $limit: 1 },
        ],
        as: 'scopeTeams',
      },
    },
    {
      $match: {
        $or: [
          { departmentId: { $in: [departmentId] } },
          { 'scopeTeams.0': { $exists: true } },
        ],
      },
    },
  ];
  const indexName = 'organizationId_1_departmentId_1_status_1__id_1';
  const pageSize = 50;
  const cursor = members[49]!._id;
  const explainMember = async (
    kind: 'department' | 'team',
    after: boolean,
    optimized: boolean,
  ) => {
    const cursorMatch = after ? { _id: { $gt: cursor } } : {};
    if (!optimized) {
      return memberships
        .aggregate([
          { $match: { organizationId, status: 'active' } },
          ...(kind === 'department'
            ? teamLookup
            : [
                { $lookup: teamLookup[0]!.$lookup },
                { $match: { 'scopeTeams.0': { $exists: true } } },
              ]),
          { $match: cursorMatch },
          { $sort: { _id: 1 } },
          { $limit: pageSize },
        ])
        .explain('executionStats');
    }
    const teamIds = members
      .slice(0, 500)
      .map((member) => member._id)
      .filter((id) => !after || id.toHexString() > cursor.toHexString())
      .slice(0, pageSize);
    return memberships
      .find(
        tenantQuery(
          organizationId,
          { departmentId, status: 'active' },
          kind === 'team' ? { _id: { $in: teamIds } } : cursorMatch,
          false,
        ),
      )
      .sort({ _id: 1 })
      .hint(indexName)
      .limit(pageSize)
      .explain('executionStats');
  };
  const explainLeave = (after: boolean) =>
    leave
      .aggregate([
        {
          $match: {
            organizationId,
            status: 'pending',
            ...(after ? { _id: { $gt: leaveCursor } } : {}),
          },
        },
        {
          $lookup: {
            from: 'memberships',
            let: { requesterId: '$userId' },
            pipeline: [
              {
                $match: {
                  organizationId,
                  status: 'active',
                  $expr: { $eq: ['$userId', '$$requesterId'] },
                },
              },
              ...teamLookup,
              { $limit: 1 },
            ],
            as: 'visibleMembers',
          },
        },
        { $match: { 'visibleMembers.0': { $exists: true } } },
        { $sort: { _id: 1 } },
        { $limit: 50 },
      ])
      .explain('executionStats');
  for (const [name, plan] of [
    [
      'department before first',
      await explainMember('department', false, false),
    ],
    [
      'department before cursor',
      await explainMember('department', true, false),
    ],
    ['team before first', await explainMember('team', false, false)],
    ['team before cursor', await explainMember('team', true, false)],
    ['pending leave first', await explainLeave(false)],
    ['pending leave after cursor', await explainLeave(true)],
    ['department after first', await explainMember('department', false, true)],
    ['department after cursor', await explainMember('department', true, true)],
    ['team after first', await explainMember('team', false, true)],
    ['team after cursor', await explainMember('team', true, true)],
  ] as const) {
    const stages =
      'stages' in plan ? (plan.stages as Record<string, unknown>[]) : [];
    const cursor = stages.find((stage) => '$cursor' in stage)?.$cursor as
      | {
          executionStats?: {
            nReturned: number;
            totalKeysExamined: number;
            totalDocsExamined: number;
          };
        }
      | undefined;
    const root =
      'executionStats' in plan
        ? (plan.executionStats as {
            nReturned: number;
            totalKeysExamined: number;
            totalDocsExamined: number;
          })
        : undefined;
    const stats = root ?? cursor?.executionStats;
    const lookupKeys = stages.reduce(
      (sum, stage) => sum + Number(stage.totalKeysExamined ?? 0),
      0,
    );
    const lookupDocs = stages.reduce(
      (sum, stage) => sum + Number(stage.totalDocsExamined ?? 0),
      0,
    );
    const winningPlan =
      'queryPlanner' in plan
        ? plan.queryPlanner.winningPlan
        : (cursor as { queryPlanner?: { winningPlan?: unknown } } | undefined)
            ?.queryPlanner?.winningPlan;
    const planText = JSON.stringify(winningPlan ?? plan);
    const indexNames = [...planText.matchAll(/"indexName":"([^"]+)"/g)].map(
      (match) => match[1],
    );
    const indexBounds = [
      ...planText.matchAll(/"indexBounds":(\{[^}]+\})/g),
    ].map((match) => {
      const bounds = JSON.parse(match[1]!) as Record<string, string[]>;
      return Object.fromEntries(
        Object.entries(bounds).map(([field, ranges]) => [
          field,
          ranges.length > 3
            ? { count: ranges.length, first: ranges[0], last: ranges.at(-1) }
            : ranges,
        ]),
      );
    });
    const blocking = [
      ...new Set([
        ...[
          ...planText.matchAll(/"stage":"(SORT|SORT_MERGE|GROUP|COLLSCAN)"/g),
        ].map((match) => match[1]),
        ...(stages.some((stage) => '$sort' in stage) ? ['$sort'] : []),
      ]),
    ];
    const fetchFilters = [
      ...planText.matchAll(/"stage":"FETCH","filter":(\{[^}]+\})/g),
    ].map((match) => match[1]);
    process.stdout.write(
      JSON.stringify({
        name,
        stages: stages.map((stage) => Object.keys(stage)[0]),
        indexNames,
        indexBounds,
        blocking,
        fetchFilters,
        nReturned: stages.length ? stages.at(-1)?.nReturned : stats?.nReturned,
        totalKeysExamined: (stats?.totalKeysExamined ?? 0) + lookupKeys,
        totalDocsExamined: (stats?.totalDocsExamined ?? 0) + lookupDocs,
        lookupIndexes: stages
          .filter((stage) => '$lookup' in stage)
          .map((stage) => stage.indexesUsed),
      }) + '\n',
    );
    if (
      name.includes('after') &&
      !name.startsWith('pending') &&
      (stats?.nReturned !== pageSize ||
        stats.totalKeysExamined > pageSize + 5 ||
        stats.totalDocsExamined > pageSize + 5 ||
        blocking.length > 0 ||
        !indexNames.includes(indexName))
    )
      throw new Error(`${name}: scoped page explain regression`);
  }
} finally {
  if (created) {
    for (const name of ['memberships', 'leave', 'teams']) {
      if (
        await database.listCollections({ name }, { nameOnly: true }).hasNext()
      )
        await database.collection(name).drop();
    }
    const remaining = await database
      .listCollections({}, { nameOnly: true })
      .toArray();
    if (remaining.length)
      throw new Error('Temporary database cleanup incomplete');
    process.stdout.write(
      'Temporary collections dropped; remaining collections: 0 (Atlas user cannot dropDatabase)\n',
    );
  }
  await connection.close();
}
