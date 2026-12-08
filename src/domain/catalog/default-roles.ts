import type { RoleKind } from '../models/role';

export const ADMIN_ROLE_KEY = 'admin';
export const DEFAULT_ROLE_KEY = 'member';

export interface SeedRole {
  key: string;
  name: string;
  description: string;
  kind: RoleKind;
  /** Initial permissions, written only when the role does not exist yet. */
  permissionKeys: string[];
}

/** Resource-management keys a senior manager gets (admin gets the whole catalog anyway). */
export const SENIOR_MANAGER_RESOURCE_KEYS: readonly string[] = [
  'projects:create',
  'projects:read-all',
  'projects:manage-all',
  'timesheets:read-all',
  'timesheets:approve',
];

export const SEED_ROLES: readonly SeedRole[] = [
  {
    key: ADMIN_ROLE_KEY,
    name: 'Admin',
    description: 'Full access. Always holds every catalog permission.',
    kind: 'system',
    permissionKeys: [],
  },
  {
    key: 'senior-manager',
    name: 'Senior Manager',
    description:
      'Can view users, roles and permissions; manage every project; approve timesheets',
    kind: 'default',
    permissionKeys: [
      'users:read',
      'roles:read',
      'permissions:read',
      'approvals:decide',
      ...SENIOR_MANAGER_RESOURCE_KEYS,
    ],
  },
  {
    key: DEFAULT_ROLE_KEY,
    name: 'Member',
    description: 'Default role of every account',
    kind: 'default',
    permissionKeys: [],
  },
];

export interface SeedGrant {
  /** Recorded once applied; never reuse or rename an id. */
  id: string;
  roleKey: string;
  permissionKeys: readonly string[];
}

/**
 * One-time additions to roles that already exist in the database (SEED_ROLES is only
 * written when a role is missing). Applied once per id, so an admin who later removes
 * a key is not overridden at the next restart.
 */
export const SEED_GRANTS: readonly SeedGrant[] = [
  {
    id: '2026-11-resource-permissions',
    roleKey: 'senior-manager',
    permissionKeys: SENIOR_MANAGER_RESOURCE_KEYS,
  },
  { id: '2026-12-approval-decide', roleKey: 'senior-manager', permissionKeys: ['approvals:decide'] },
];
