import mongoose from 'mongoose';
import { AppError } from '../errors/app-error.js';
import { constantEqual, hmac } from './auth-crypto.js';

type CursorList =
  | 'organizations'
  | 'roles'
  | 'memberships'
  | 'members-scoped'
  | 'invitations'
  | 'departments'
  | 'teams'
  | 'leave-mine'
  | 'leave-pending';
const pattern = /^([a-f\d]{24})\.([A-Za-z\d_-]{43})$/i;
const sortId = '_id:asc';

function signature(
  list: CursorList,
  subjectId: mongoose.Types.ObjectId,
  rowId: string,
) {
  return hmac('pagination-cursor', `${list}:${sortId}:${subjectId}:${rowId}`);
}

export function encodeCursor(
  rowId: string,
  list: CursorList,
  subjectId: mongoose.Types.ObjectId,
) {
  return `${rowId}.${signature(list, subjectId, rowId)}`;
}

export function decodeCursor(
  value: string,
  list: CursorList,
  subjectId: mongoose.Types.ObjectId,
) {
  const match = pattern.exec(value);
  if (
    !match ||
    !constantEqual(match[2]!, signature(list, subjectId, match[1]!))
  )
    throw new AppError(400, 'INVALID_CURSOR', 'Invalid cursor');
  return match[1]!;
}
