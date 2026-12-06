import { SEED_ROLES, SEED_GRANTS } from './default-roles';
import { CATALOG_KEYS, PERMISSION_CATALOG } from './permission-catalog';

const RESOURCE_KEYS = [
  'projects:create',
  'projects:read-all',
  'projects:manage-all',
  'projects:delete',
  'timesheets:read-all',
  'timesheets:approve',
];

describe('permission catalog', () => {
  it('contains the six resource-management keys with descriptions', () => {
    for (const key of RESOURCE_KEYS) {
      const entry = PERMISSION_CATALOG.find((p) => p.key === key);
      expect(entry?.description.length).toBeGreaterThan(0);
    }
  });

  it('has unique keys', () => {
    expect(new Set(CATALOG_KEYS).size).toBe(CATALOG_KEYS.length);
  });

  it('only seeds and grants keys that exist in the catalog', () => {
    const used = [
      ...SEED_ROLES.flatMap((r) => r.permissionKeys),
      ...SEED_GRANTS.flatMap((g) => g.permissionKeys),
    ];
    for (const key of used) expect(CATALOG_KEYS).toContain(key);
  });

  it('senior-manager gets 5 resource keys, never projects:delete; member none', () => {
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

it('catalog grants global activity access only through the admin catalog policy', () => {
  expect(CATALOG_KEYS).toContain('activities:read-all');
  expect(
    PERMISSION_CATALOG.find((p) => p.key === 'activities:read-all')
      ?.description,
  ).toBeTruthy();
  for (const role of SEED_ROLES.filter((r) => r.key !== 'admin'))
    expect(role.permissionKeys).not.toContain('activities:read-all');
});
