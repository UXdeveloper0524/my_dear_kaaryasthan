import { guardedDb } from '../../lib/guarded-db.js';
import {
  AuthAudit,
  AuthNotification,
  AuthToken,
  RefreshToken,
  Session,
  User,
} from './models.js';

// Native-driver range and set queries are confined to repository operations.
// Callers supply server-built filters from validated scalar inputs.
export const authOperations = {
  User: guardedDb(User),
  Session: guardedDb(Session),
  RefreshToken: guardedDb(RefreshToken),
  AuthToken: guardedDb(AuthToken),
  AuthAudit: guardedDb(AuthAudit),
  AuthNotification: guardedDb(AuthNotification),
};
