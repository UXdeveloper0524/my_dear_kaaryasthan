import type { ClientSession, HydratedDocument, Model } from 'mongoose';
import mongoose from 'mongoose';

// Only server-built filters reach this adapter. It deliberately uses the driver for
// operators that Mongoose's global sanitizeFilter would otherwise rewrite.
const operators = new Set([
  '$and',
  '$or',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$ne',
  '$in',
  '$exists',
  '$type',
]);

function assertFilter(value: unknown): void {
  if (value === null || typeof value !== 'object' || value instanceof Date)
    return;
  if (Array.isArray(value)) {
    value.forEach(assertFilter);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('$') && !operators.has(key))
      throw new Error('Unsafe database operator');
    assertFilter(child);
  }
}

type Options = {
  session?: ClientSession | null;
  returnDocument?: 'after' | 'before';
};
type GuardedDocument<T> = HydratedDocument<T> & {
  _id: mongoose.Types.ObjectId;
};
type GuardedQuery<R> = PromiseLike<R> & {
  sort(order: Record<string, 1 | -1>): GuardedQuery<R>;
  limit(count: number): GuardedQuery<R>;
  select(fields: string): GuardedQuery<R>;
  session(session: ClientSession | null): GuardedQuery<R>;
  exec(): Promise<R>;
};

export function guardedDb<T extends object>(model: Model<T>) {
  const collection =
    model.collection as unknown as mongoose.mongo.Collection<mongoose.mongo.Document>;
  function castIds(value: unknown, field?: string): unknown {
    if (
      typeof value === 'string' &&
      field &&
      model.schema.path(field)?.instance === 'ObjectId' &&
      mongoose.isValidObjectId(value)
    )
      return new mongoose.Types.ObjectId(value);
    if (Array.isArray(value)) return value.map((item) => castIds(item, field));
    if (
      value === null ||
      typeof value !== 'object' ||
      value instanceof Date ||
      value instanceof mongoose.Types.ObjectId
    )
      return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        castIds(child, key.startsWith('$') ? field : key),
      ]),
    );
  }
  const checked = (filter: object) => {
    assertFilter(filter);
    return castIds(filter) as mongoose.mongo.Filter<mongoose.mongo.Document>;
  };
  const hydrate = (
    row: mongoose.mongo.Document | null,
  ): GuardedDocument<T> | null =>
    row ? (model.hydrate(row) as GuardedDocument<T>) : null;
  const query = (filter: object, single: boolean) => {
    const options: mongoose.mongo.FindOptions = {};
    const result = {
      sort(order: Record<string, 1 | -1>) {
        for (const [field, direction] of Object.entries(order))
          if (
            !field ||
            field.startsWith('$') ||
            field.includes('.') ||
            (direction !== 1 && direction !== -1)
          )
            throw new Error('Unsafe sort');
        options.sort = order;
        return result;
      },
      limit(count: number) {
        options.limit = count;
        return result;
      },
      select(fields: string) {
        options.projection = Object.fromEntries(
          fields
            .split(/\s+/)
            .filter(Boolean)
            .map((field) => [field, 1]),
        );
        return result;
      },
      session(session: ClientSession | null) {
        options.session = session ?? undefined;
        return result;
      },
      async exec() {
        const safe = checked(filter);
        if (single) return hydrate(await collection.findOne(safe, options));
        return (await collection.find(safe, options).toArray()).map((row) =>
          hydrate(row)!,
        );
      },
      then(
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) {
        return result.exec().then(onFulfilled, onRejected);
      },
    };
    return result;
  };
  return {
    find(filter: object) {
      return query(filter, false) as GuardedQuery<GuardedDocument<T>[]>;
    },
    findOne(filter: object) {
      return query(filter, true) as GuardedQuery<GuardedDocument<T> | null>;
    },
    async updateOne(filter: object, update: object, options: Options = {}) {
      return collection.updateOne(
        checked(filter),
        update as mongoose.mongo.UpdateFilter<mongoose.mongo.Document>,
        { session: options.session ?? undefined },
      );
    },
    async updateMany(filter: object, update: object, options: Options = {}) {
      return collection.updateMany(
        checked(filter),
        update as mongoose.mongo.UpdateFilter<mongoose.mongo.Document>,
        { session: options.session ?? undefined },
      );
    },
    async findOneAndUpdate(
      filter: object,
      update: object,
      options: Options = {},
    ) {
      return hydrate(
        await collection.findOneAndUpdate(
          checked(filter),
          update as mongoose.mongo.UpdateFilter<mongoose.mongo.Document>,
          {
            session: options.session ?? undefined,
            returnDocument: options.returnDocument ?? 'before',
          },
        ),
      );
    },
  };
}
