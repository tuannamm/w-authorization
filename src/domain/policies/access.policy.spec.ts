import {
  assertNotLastAdmin,
  effectiveRoleKey,
  resolveEffectiveAccess,
} from './access.policy';

const catalog = ['users:read', 'roles:read', 'roles:write'];

describe('effectiveRoleKey', () => {
  it('defaults to member without an assignment', () => {
    expect(effectiveRoleKey(null)).toBe('member');
  });
  it('uses the assignment', () => {
    expect(
      effectiveRoleKey({
        userId: 'u',
        roleKey: 'qa',
        assignedBy: 'a',
        assignedAt: '',
      }),
    ).toBe('qa');
  });
});

describe('resolveEffectiveAccess', () => {
  it('gives admin the whole catalog, sorted, ignoring stored keys', () => {
    expect(
      resolveEffectiveAccess(
        'u1',
        { key: 'admin', name: 'Admin', permissionKeys: [] },
        catalog,
      ),
    ).toEqual({
      userId: 'u1',
      role: { key: 'admin', name: 'Admin' },
      permissions: ['roles:read', 'roles:write', 'users:read'],
    });
  });
  it('uses the role list for other roles, de-duplicated and sorted', () => {
    expect(
      resolveEffectiveAccess(
        'u2',
        {
          key: 'qa',
          name: 'QA',
          permissionKeys: ['users:read', 'roles:read', 'users:read'],
        },
        catalog,
      ).permissions,
    ).toEqual(['roles:read', 'users:read']);
  });
});

describe('assertNotLastAdmin', () => {
  it('blocks demoting the only admin', () => {
    expect(() => assertNotLastAdmin('admin', 'member', 1)).toThrow(
      expect.objectContaining({ code: 'LAST_ADMIN_PROTECTED' }),
    );
  });
  it('allows demotion when another admin remains', () => {
    expect(() => assertNotLastAdmin('admin', 'member', 2)).not.toThrow();
  });
  it('allows re-assigning admin and promoting non-admins', () => {
    expect(() => assertNotLastAdmin('admin', 'admin', 1)).not.toThrow();
    expect(() => assertNotLastAdmin('member', 'admin', 0)).not.toThrow();
  });
});

it('admin automatically receives activities:read and activities:read-all from the real catalog', () => {
  const permissions = resolveEffectiveAccess('admin', {
    key: 'admin',
    name: 'Admin',
    permissionKeys: [],
  }).permissions;
  expect(permissions).toContain('activities:read');
  expect(permissions).toContain('activities:read-all');
});

it('grants workflow management only to admin', () => {
  expect(
    resolveEffectiveAccess('admin', {
      key: 'admin',
      name: 'Admin',
      permissionKeys: [],
    }).permissions,
  ).toContain('workflows:manage');
  expect(
    resolveEffectiveAccess('user', {
      key: 'custom',
      name: 'Custom',
      permissionKeys: ['workflows:manage'],
    }).permissions,
  ).not.toContain('workflows:manage');
});

it('retains activities:read and defensively drops activities:read-all from non-admin stored roles', () => {
  expect(
    resolveEffectiveAccess('ordinary-user', {
      key: 'ordinary-reviewer',
      name: 'Ordinary Reviewer',
      permissionKeys: ['users:read', 'activities:read', 'activities:read-all'],
    }).permissions,
  ).toEqual(['activities:read', 'users:read']);
});

it('excludes approval decisions from admin even if stored on the role', () => {
  const access = resolveEffectiveAccess('u', {
    key: 'admin',
    name: 'Admin',
    permissionKeys: ['approvals:decide'],
  });
  expect(access.permissions).not.toContain('approvals:decide');
  expect(access.permissions).toContain('approvals:read-all');
});

it('uses approval decisions granted to senior-manager or a custom role', () => {
  for (const key of ['senior-manager', 'custom']) {
    const access = resolveEffectiveAccess('u', {
      key,
      name: key,
      permissionKeys: ['approvals:decide', 'approvals:read-all'],
    });
    expect(access.permissions).toContain('approvals:decide');
    expect(access.permissions).not.toContain('approvals:read-all');
  }
  expect(
    resolveEffectiveAccess('u', {
      key: 'member',
      name: 'Member',
      permissionKeys: [],
    }).permissions,
  ).not.toContain('approvals:decide');
});
