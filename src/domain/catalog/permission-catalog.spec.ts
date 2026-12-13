import { SEED_ROLES, SEED_GRANTS } from './default-roles';
import {
  ADMIN_ONLY_PERMISSIONS,
  CATALOG_KEYS,
  NOT_GRANTED_TO_ADMIN_PERMISSION_SET,
  PERMISSION_CATALOG,
} from './permission-catalog';

const RESOURCE_KEYS = [
  'projects:create',
  'projects:read-all',
  'projects:manage-all',
  'projects:delete',
  'timesheets:read-all',
];

describe('permission catalog', () => {
  it('contains the five resource-management keys with descriptions', () => {
    for (const key of RESOURCE_KEYS) {
      const entry = PERMISSION_CATALOG.find((p) => p.key === key);
      expect(entry?.description.length).toBeGreaterThan(0);
    }
  });

  it('has unique keys', () => {
    expect(new Set(CATALOG_KEYS).size).toBe(CATALOG_KEYS.length);
  });

  it('does not catalog, seed or grant the retired timesheet approval permission', () => {
    expect(CATALOG_KEYS).not.toContain('timesheets:approve');
    for (const role of SEED_ROLES)
      expect(role.permissionKeys).not.toContain('timesheets:approve');
    for (const grant of SEED_GRANTS)
      expect(grant.permissionKeys).not.toContain('timesheets:approve');
  });

  it('only seeds and grants keys that exist in the catalog', () => {
    const used = [
      ...SEED_ROLES.flatMap((r) => r.permissionKeys),
      ...SEED_GRANTS.flatMap((g) => g.permissionKeys),
    ];
    for (const key of used) expect(CATALOG_KEYS).toContain(key);
  });

  it('senior-manager gets 4 resource keys, never projects:delete; member none', () => {
    const senior = SEED_ROLES.find((r) => r.key === 'senior-manager');
    expect(senior?.permissionKeys).toEqual(
      expect.arrayContaining(
        RESOURCE_KEYS.filter((k) => k !== 'projects:delete'),
      ),
    );
    expect(senior?.permissionKeys).not.toContain('projects:delete');
    expect(SEED_ROLES.find((r) => r.key === 'member')?.permissionKeys).toEqual(
      [],
    );
  });
});

it('catalog includes activities:read as assignable and not seeded by default', () => {
  expect(CATALOG_KEYS).toContain('activities:read');
  expect(
    PERMISSION_CATALOG.find((p) => p.key === 'activities:read')?.description,
  ).toBeTruthy();
  expect(ADMIN_ONLY_PERMISSIONS).not.toContain('activities:read');
  for (const role of SEED_ROLES) {
    expect(role.permissionKeys).not.toContain('activities:read');
  }
  for (const grant of SEED_GRANTS) {
    expect(grant.permissionKeys).not.toContain('activities:read');
  }
});

it('catalog grants global activity access only through the admin catalog policy', () => {
  expect(CATALOG_KEYS).toContain('activities:read-all');
  expect(
    PERMISSION_CATALOG.find((p) => p.key === 'activities:read-all')
      ?.description,
  ).toBeTruthy();
  for (const role of SEED_ROLES.filter((r) => r.key !== 'admin'))
    expect(role.permissionKeys).not.toContain('activities:read-all');
});

it('seeds approval decisions for senior managers and reserves read-all for admin', () => {
  expect(CATALOG_KEYS).toEqual(expect.arrayContaining(['approvals:decide', 'approvals:read-all']));
  expect(SEED_ROLES.find((r) => r.key === 'senior-manager')?.permissionKeys).toContain('approvals:decide');
  expect(SEED_GRANTS.some((g) => g.roleKey === 'senior-manager' && g.permissionKeys.includes('approvals:decide'))).toBe(true);
  for (const role of SEED_ROLES.filter((r) => r.key !== 'admin'))
    expect(role.permissionKeys).not.toContain('approvals:read-all');
});

it('reserves type management for the admin role', () => {
  expect(CATALOG_KEYS).toContain('types:manage');
  expect(ADMIN_ONLY_PERMISSIONS).toContain('types:manage');
  expect(NOT_GRANTED_TO_ADMIN_PERMISSION_SET.has('types:manage')).toBe(false);
  for (const role of SEED_ROLES.filter((r) => r.key !== 'admin'))
    expect(role.permissionKeys).not.toContain('types:manage');
});


it('reserves dead-letter management for the admin catalog policy', () => {
  expect(CATALOG_KEYS).toContain('dlq:manage');
  expect(ADMIN_ONLY_PERMISSIONS).toContain('dlq:manage');
  expect(NOT_GRANTED_TO_ADMIN_PERMISSION_SET.has('dlq:manage')).toBe(false);
  for (const role of SEED_ROLES.filter((r) => r.key !== 'admin'))
    expect(role.permissionKeys).not.toContain('dlq:manage');
});

it('reserves password reset for the admin catalog policy', () => {
  expect(CATALOG_KEYS).toContain('users:reset-password');
  expect(ADMIN_ONLY_PERMISSIONS).toContain('users:reset-password');
  expect(NOT_GRANTED_TO_ADMIN_PERMISSION_SET.has('users:reset-password')).toBe(false);
  for (const role of SEED_ROLES.filter((r) => r.key !== 'admin'))
    expect(role.permissionKeys).not.toContain('users:reset-password');
  for (const grant of SEED_GRANTS)
    expect(grant.permissionKeys).not.toContain('users:reset-password');
});
