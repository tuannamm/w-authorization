import { ListUsersByPermissionHandler } from './access-query.handlers';
import { ListUsersByPermissionQuery } from './access.queries';
import { makeWorld } from '../testing/fakes';

async function fixture() {
  const world = makeWorld();
  await world.roles.insert({
    key: 'reviewer',
    name: 'Reviewer',
    kind: 'custom',
    permissionKeys: ['approvals:decide', 'approvals:read-all', 'retired:key'],
  });
  for (const [userId, roleKey] of [
    ['z-senior', 'senior-manager'],
    ['a-custom', 'reviewer'],
    ['m-member', 'member'],
    ['b-senior', 'senior-manager'],
  ]) {
    await world.userRoles.assign(userId, roleKey, 'root');
  }
  return {
    ...world,
    handler: new ListUsersByPermissionHandler(world.roles, world.userRoles),
  };
}

it('includes senior managers and custom roles, excludes admin and members for approvals:decide', async () => {
  const { handler } = await fixture();
  expect(
    await handler.execute(
      new ListUsersByPermissionQuery({ permission: 'approvals:decide' }),
    ),
  ).toEqual({
    userIds: ['a-custom', 'b-senior', 'z-senior'],
    nextCursor: null,
  });
});

it('uses admin auto-grants and removes admin-only permissions from custom roles', async () => {
  const { handler } = await fixture();
  expect(
    await handler.execute(
      new ListUsersByPermissionQuery({ permission: 'approvals:read-all' }),
    ),
  ).toEqual({ userIds: ['root'], nextCursor: null });
});

it('paginates across roles with exclusive stable userId cursors', async () => {
  const { handler, userRoles } = await fixture();
  const first = await handler.execute(
    new ListUsersByPermissionQuery({
      permission: 'approvals:decide',
      limit: 2,
    }),
  );
  expect(first).toEqual({
    userIds: ['a-custom', 'b-senior'],
    nextCursor: 'b-senior',
  });
  await userRoles.assign('a-earlier', 'reviewer', 'root');
  const second = await handler.execute(
    new ListUsersByPermissionQuery({
      permission: 'approvals:decide',
      limit: 2,
      cursor: first.nextCursor!,
    }),
  );
  expect(second).toEqual({ userIds: ['z-senior'], nextCursor: null });
  expect(
    await handler.execute(
      new ListUsersByPermissionQuery({
        permission: 'approvals:decide',
        cursor: 'z-senior',
      }),
    ),
  ).toEqual({ userIds: [], nextCursor: null });
});

it('returns empty for unknown permissions even when stored on a custom role', async () => {
  const { handler, userRoles } = await fixture();
  const list = jest.spyOn(userRoles, 'listUserIdsByRoles');
  expect(
    await handler.execute(
      new ListUsersByPermissionQuery({ permission: 'retired:key' }),
    ),
  ).toEqual({ userIds: [], nextCursor: null });
  expect(list).not.toHaveBeenCalled();
});

it('omits unassigned default members and marks incomplete results when member grants the permission', async () => {
  const { handler, roles, directory } = await fixture();
  directory.add('unassigned-member');
  await roles.addPermissions('member', ['approvals:decide']);
  expect(
    await handler.execute(
      new ListUsersByPermissionQuery({ permission: 'approvals:decide' }),
    ),
  ).toEqual({
    userIds: ['a-custom', 'b-senior', 'm-member', 'z-senior'],
    nextCursor: null,
    includesUnassignedDefaultMembers: true,
  });
  expect(
    await handler.execute(
      new ListUsersByPermissionQuery({
        permission: 'approvals:decide',
        cursor: 'z-senior',
      }),
    ),
  ).toEqual({
    userIds: [],
    nextCursor: null,
    includesUnassignedDefaultMembers: true,
  });
});

it('does not consult identity accounts or filter missing/locked stored assignments', async () => {
  const { handler, directory } = await fixture();
  directory.add('b-senior', false);
  const find = jest.spyOn(directory, 'find');
  expect(
    (
      await handler.execute(
        new ListUsersByPermissionQuery({ permission: 'approvals:decide' }),
      )
    ).userIds,
  ).toEqual(['a-custom', 'b-senior', 'z-senior']);
  expect(find).not.toHaveBeenCalled();
});

it('uses a default page size of 200', async () => {
  const { handler, userRoles } = await fixture();
  const list = jest.spyOn(userRoles, 'listUserIdsByRoles');
  await handler.execute(
    new ListUsersByPermissionQuery({ permission: 'approvals:decide' }),
  );
  expect(list).toHaveBeenCalledWith(
    ['reviewer', 'senior-manager'],
    201,
    undefined,
  );
});
