import type { Permission } from '../models/permission';

/**
 * Source of truth for permissions. A permission only means something when code
 * checks it, so the catalog lives in code and is synced into the database at boot.
 */
export const PERMISSION_CATALOG: readonly Permission[] = [
  { key: 'approvals:decide', description: 'Decide approval requests' },
  { key: 'approvals:read-all', description: 'View all approval requests' },
  {
    key: 'activities:read',
    description: 'View labelled system activity',
  },
  {
    key: 'activities:read-all',
    description: 'View all activity, including undefined events',
  },
  { key: 'dlq:manage', description: 'Manage dead-letter messages' },
  { key: 'workflows:manage', description: 'Manage workflows' },
  { key: 'users:read', description: 'View user accounts' },
  { key: 'users:reset-password', description: 'Reset user passwords' },
  { key: 'users:write', description: 'Create, update and lock user accounts' },
  { key: 'roles:read', description: 'View roles and user roles' },
  {
    key: 'roles:write',
    description: 'Create, update and delete roles; edit role permissions',
  },
  { key: 'roles:assign', description: 'Assign a role to a user' },
  { key: 'permissions:read', description: 'View the permission catalog' },
  // Resource management (w-resource-management); enforced only at the gateway.
  { key: 'projects:create', description: 'Create projects' },
  {
    key: 'projects:read-all',
    description: 'View every project, its members, tasks and time entries',
  },
  {
    key: 'projects:manage-all',
    description:
      'Manage any project: update, archive/restore, set PM, members, tasks',
  },
  { key: 'projects:delete', description: 'Delete archived projects' },
  { key: 'timesheets:read-all', description: 'View every timesheet' },
  {
    key: 'types:manage',
    description: 'Create, edit and deactivate project and task types',
  },
];

export const CATALOG_KEYS: readonly string[] = PERMISSION_CATALOG.map(
  (permission) => permission.key,
);

/** Permissions reserved exclusively for the built-in admin role. */
export const ADMIN_ONLY_PERMISSIONS: readonly string[] = [
  'users:reset-password',
  'activities:read-all',
  'approvals:read-all',
  'types:manage',
  'dlq:manage',
  'workflows:manage',
];

export const ADMIN_ONLY_PERMISSION_SET: ReadonlySet<string> = new Set(
  ADMIN_ONLY_PERMISSIONS,
);

/** Permissions excluded from the admin role's automatic catalog grant. */
export const NOT_GRANTED_TO_ADMIN_PERMISSION_SET: ReadonlySet<string> = new Set(
  ['approvals:decide'],
);
