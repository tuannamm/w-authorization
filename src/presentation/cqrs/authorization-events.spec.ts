import { EventBus } from '@nestjs/cqrs';
import { AuthorizationEventPublisher } from '../../infrastructure/events/authorization-event.publisher';
import { UnitOfWork } from '@lib-infrastructure/database';
import { makeWorld } from '../../application/testing/fakes';
import {
  AddRolePermissionsCommand,
  AssignUserRoleCommand,
  CreateRoleCommand,
  DeleteRoleCommand,
  RemoveRolePermissionsCommand,
  UpdateRoleCommand,
} from '../../application/commands/role.commands';
import {
  CatalogSyncedEvent,
  RolesChangedEvent,
  UserRolesChangedEvent,
} from '../../infrastructure/events/authorization.events';
import { TransactionalRbacSeeder } from '../../bootstrap/transactional-rbac.seeder';
import {
  NestAddRolePermissionsHandler,
  NestAssignUserRoleHandler,
  NestCreateRoleHandler,
  NestDeleteRoleHandler,
  NestRemoveRolePermissionsHandler,
  NestUpdateRoleHandler,
} from './authorization.handlers';

describe('authorization event publishing', () => {
  let active: boolean;
  let publish: jest.Mock;
  let uow: UnitOfWork;
  let events: EventBus;
  beforeEach(() => {
    active = false;
    publish = jest.fn(() => expect(active).toBe(true));
    events = { publish } as unknown as EventBus;
    uow = {
      run: async (fn: () => Promise<unknown>) => {
        active = true;
        try {
          return await fn();
        } finally {
          active = false;
        }
      },
    } as UnitOfWork;
  });

  it('publishes every API mutation inside its transaction', async () => {
    const w = makeWorld();
    w.directory.add('user');
    const args = [w.roles, w.userRoles, w.guard, uow, new AuthorizationEventPublisher(events)] as const;
    await new NestCreateRoleHandler(...args).execute(
      new CreateRoleCommand({ key: 'qa', name: 'QA' }, w.root),
    );
    await new NestUpdateRoleHandler(...args).execute(
      new UpdateRoleCommand({ key: 'qa', patch: { name: 'Tester' } }, w.root),
    );
    await new NestAddRolePermissionsHandler(...args).execute(
      new AddRolePermissionsCommand(
        { key: 'qa', permissionKeys: ['users:read'] },
        w.root,
      ),
    );
    await new NestRemoveRolePermissionsHandler(...args).execute(
      new RemoveRolePermissionsCommand(
        { key: 'qa', permissionKeys: ['users:read'] },
        w.root,
      ),
    );
    await new NestAssignUserRoleHandler(w.directory, ...args).execute(
      new AssignUserRoleCommand({ userId: 'user', roleKey: 'member' }, w.root),
    );
    await new NestDeleteRoleHandler(...args).execute(
      new DeleteRoleCommand({ key: 'qa' }, w.root),
    );
    expect(publish.mock.calls.map(([event]) => event)).toEqual([
      expect.objectContaining({ data: { roleKey: 'qa', change: 'created' } }),
      ...Array.from({ length: 3 }, () =>
        expect.objectContaining({ data: { roleKey: 'qa', change: 'updated' } }),
      ),
      expect.objectContaining({ data: { userId: 'user' } }),
      expect.objectContaining({ data: { roleKey: 'qa', change: 'deleted' } }),
    ]);
    expect(publish.mock.calls[0][0]).toBeInstanceOf(RolesChangedEvent);
    expect(publish.mock.calls[4][0]).toBeInstanceOf(UserRolesChangedEvent);
    publish.mockClear();
    await expect(
      new NestCreateRoleHandler(...args).execute(
        new CreateRoleCommand({ key: 'member', name: 'Duplicate' }, w.root),
      ),
    ).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
  });

  it('emits catalog changes and bootstrap assignment only when they change', async () => {
    const previous = process.env.BOOTSTRAP_ADMIN_USER_ID;
    process.env.BOOTSTRAP_ADMIN_USER_ID = 'bootstrap-user';
    try {
      const w = makeWorld();
      w.roles.roles.clear();
      w.permissions.stored = [];
      const seeder = new TransactionalRbacSeeder(
        w.permissions,
        w.roles,
        w.userRoles,
        w.seedGrants,
        uow,
        events,
      );
      await seeder.seed();
      expect(publish.mock.calls.map(([event]) => event.constructor)).toEqual([
        CatalogSyncedEvent,
        UserRolesChangedEvent,
      ]);
      publish.mockClear();
      await seeder.seed();
      expect(publish).not.toHaveBeenCalled();
      await w.roles.addPermissions('member', ['obsolete:read']);
      w.permissions.stored.push({ key: 'obsolete:read', description: 'old' });
      await seeder.seed();
      expect(publish.mock.calls.map(([event]) => event.constructor)).toEqual([
        CatalogSyncedEvent,
      ]);
    } finally {
      if (previous === undefined) delete process.env.BOOTSTRAP_ADMIN_USER_ID;
      else process.env.BOOTSTRAP_ADMIN_USER_ID = previous;
    }
  });
});
