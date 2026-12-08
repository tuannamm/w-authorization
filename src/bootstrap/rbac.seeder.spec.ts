import { makeWorld } from '../application/testing/fakes';
import {
  SEED_GRANTS,
  SENIOR_MANAGER_RESOURCE_KEYS,
} from '../domain/catalog/default-roles';
import { PERMISSION_CATALOG } from '../domain/catalog/permission-catalog';
import { RbacSeeder } from './rbac.seeder';

function seeder(w: ReturnType<typeof makeWorld>, bootstrapAdmin?: string) {
  return new RbacSeeder(
    w.permissions,
    w.roles,
    w.userRoles,
    w.seedGrants,
    bootstrapAdmin,
  );
}

describe('RbacSeeder', () => {
  const empty = () => {
    const w = makeWorld();
    w.roles.roles.clear();
    w.userRoles.assignments.clear();
    w.permissions.stored = [];
    w.seedGrants.applied.clear();
    return w;
  };

  it('creates the catalog and the three roles', async () => {
    const w = empty();
    await seeder(w).seed();
    expect(w.permissions.stored).toEqual(PERMISSION_CATALOG);
    expect([...w.roles.roles.keys()].sort()).toEqual([
      'admin',
      'member',
      'senior-manager',
    ]);
    expect(w.roles.roles.get('admin')).toMatchObject({
      kind: 'system',
      permissionKeys: [],
    });
    expect(w.roles.roles.get('member')?.kind).toBe('default');
  });

  it('never overwrites roles an admin already edited', async () => {
    const w = empty();
    await seeder(w).seed();
    await w.roles.addPermissions('member', ['users:read']);
    await w.roles.update('senior-manager', { name: 'Chief' });
    await seeder(w).seed();
    expect(w.roles.roles.get('member')?.permissionKeys).toEqual(['users:read']);
    expect(w.roles.roles.get('senior-manager')?.name).toBe('Chief');
  });

  it('prunes keys that left the catalog from every role', async () => {
    const w = empty();
    await seeder(w).seed();
    w.permissions.stored.push({ key: 'old:thing', description: 'gone' });
    await w.roles.addPermissions('member', ['old:thing', 'users:read']);
    await seeder(w).seed();
    expect(w.permissions.stored.map((p) => p.key)).not.toContain('old:thing');
    expect(w.roles.roles.get('member')?.permissionKeys).toEqual(['users:read']);
  });

  it('promotes BOOTSTRAP_ADMIN_USER_ID once and again after a demotion', async () => {
    const w = empty();
    await seeder(w, ' kc-1 ').seed();
    expect(w.userRoles.assignments.get('kc-1')).toMatchObject({
      roleKey: 'admin',
      assignedBy: 'bootstrap',
    });
    await w.userRoles.assign('kc-1', 'member', 'someone');
    await seeder(w, 'kc-1').seed();
    expect(w.userRoles.assignments.get('kc-1')?.roleKey).toBe('admin');
  });

  it('removes legacy timesheet approval from seeded and custom roles without replaying grants', async () => {
    const w = empty();
    await seeder(w).seed();
    w.permissions.stored.push({ key: 'timesheets:approve', description: 'Retired permission' });
    await w.roles.addPermissions('senior-manager', ['timesheets:approve']);
    await w.roles.removePermissions('senior-manager', ['projects:create']);
    await w.roles.insertIfMissing({
      key: 'custom-reviewer',
      name: 'Custom Reviewer',
      kind: 'custom',
      permissionKeys: ['timesheets:approve', 'users:read'],
    });

    await seeder(w).seed();
    await seeder(w).seed();

    expect(w.permissions.stored.map((permission) => permission.key)).not.toContain('timesheets:approve');
    expect(w.roles.roles.get('senior-manager')?.permissionKeys).not.toContain('timesheets:approve');
    expect(w.roles.roles.get('senior-manager')?.permissionKeys).not.toContain('projects:create');
    expect(w.roles.roles.get('senior-manager')?.permissionKeys).toContain('approvals:decide');
    expect(w.roles.roles.get('custom-reviewer')?.permissionKeys).toEqual(['users:read']);
  });

  it('does not rewrite an existing admin assignment', async () => {
    const w = empty();
    await w.userRoles.assign('kc-1', 'admin', 'root');
    await seeder(w, 'kc-1').seed();
    expect(w.userRoles.assignments.get('kc-1')?.assignedBy).toBe('root');
  });

  it('assigns nobody without the variable', async () => {
    const w = empty();
    await seeder(w, '  ').seed();
    expect(w.userRoles.assignments.size).toBe(0);
  });

  describe('resource permission seed grant', () => {
    const grant = SEED_GRANTS[0];
    // A senior-manager created before the resource permissions existed.
    const legacy = async () => {
      const w = empty();
      await w.roles.insertIfMissing({
        key: 'senior-manager',
        name: 'Senior Manager',
        kind: 'default',
        permissionKeys: ['users:read', 'roles:read', 'permissions:read'],
      });
      return w;
    };

    it('gives a fresh senior-manager the resource keys and records the grant', async () => {
      const w = empty();
      await seeder(w).seed();
      expect(w.roles.roles.get('senior-manager')?.permissionKeys).toEqual(
        expect.arrayContaining([...SENIOR_MANAGER_RESOURCE_KEYS]),
      );
      expect(w.roles.roles.get('member')?.permissionKeys).toEqual([]);
      expect(w.seedGrants.applied.has(grant.id)).toBe(true);
    });

    it('never gives senior-manager projects:delete', () => {
      expect(SENIOR_MANAGER_RESOURCE_KEYS).not.toContain('projects:delete');
    });

    it('adds the keys to an existing role once', async () => {
      const w = await legacy();
      await seeder(w).seed();
      expect(w.roles.roles.get('senior-manager')?.permissionKeys).toEqual([
        'users:read',
        'roles:read',
        'permissions:read',
        ...grant.permissionKeys,
        'approvals:decide',
      ]);
    });

    it('keeps an admin removal across restarts', async () => {
      const w = await legacy();
      await seeder(w).seed();
      await w.roles.removePermissions('senior-manager', ['projects:create']);
      await seeder(w).seed();
      await seeder(w).seed();
      expect(w.roles.roles.get('senior-manager')?.permissionKeys).not.toContain(
        'projects:create',
      );
    });

    it('replicas booting together write a single record and converge', async () => {
      const w = await legacy();
      const record = jest.spyOn(w.seedGrants, 'record');
      await Promise.all([seeder(w).seed(), seeder(w).seed(), seeder(w).seed()]);
      expect(w.seedGrants.applied.size).toBe(SEED_GRANTS.length);
      expect(record.mock.results.length).toBeGreaterThanOrEqual(1);
      expect(
        w.roles.roles.get('senior-manager')?.permissionKeys.sort(),
      ).toEqual(
        [
          'users:read',
          'roles:read',
          'permissions:read',
          ...grant.permissionKeys,
          'approvals:decide',
        ].sort(),
      );
    });

    it('a crash between apply and record re-applies at the next boot', async () => {
      const w = await legacy();
      jest
        .spyOn(w.seedGrants, 'record')
        .mockRejectedValueOnce(new Error('crashed'));
      await expect(seeder(w).seed()).rejects.toThrow('crashed');
      expect(w.seedGrants.applied.has(grant.id)).toBe(false);
      // keys were applied but not recorded; the next boot applies again, harmlessly
      await seeder(w).seed();
      expect(w.seedGrants.applied.has(grant.id)).toBe(true);
      const keys = w.roles.roles.get('senior-manager')?.permissionKeys ?? [];
      expect(keys.filter((k) => k === 'timesheets:read-all')).toHaveLength(1);
    });

    it('does not apply when applying itself fails, and retries next boot', async () => {
      const w = await legacy();
      jest
        .spyOn(w.roles, 'addPermissions')
        .mockRejectedValueOnce(new Error('db down'));
      await expect(seeder(w).seed()).rejects.toThrow('db down');
      expect(w.seedGrants.applied.has(grant.id)).toBe(false);
      await seeder(w).seed();
      expect(w.roles.roles.get('senior-manager')?.permissionKeys).toContain(
        'timesheets:read-all',
      );
    });
  });
});
