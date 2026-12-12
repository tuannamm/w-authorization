import { randomUUID } from 'node:crypto';
import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CqrsModule, EventBus } from '@nestjs/cqrs';
import {
  DatabaseModule,
  UnitOfWork,
  getDatabaseConnectionToken,
  type DatabaseConnection,
} from '@lib-infrastructure/database';
import {
  EventPublishModule,
  OUTBOX_COLLECTION,
} from '@lib-infrastructure/events';
import { CreateRoleCommand } from '../src/application/commands/role.commands';
import { AuthorizationGuard } from '../src/application/security/authorization.guard';
import {
  CatalogSyncedEvent,
  RolesChangedEvent,
  UserRolesChangedEvent,
} from '../src/infrastructure/events/authorization.events';
import { RoleRepository } from '../src/infrastructure/persistence/mongoose/role/role.repository';
import { UserRoleRepository } from '../src/infrastructure/persistence/mongoose/user-role/user-role.repository';
import { NestCreateRoleHandler } from '../src/presentation/cqrs/authorization.handlers';
import { AuthorizationEventPublisher } from '../src/infrastructure/events/authorization-event.publisher';
import { PermissionRepository } from '../src/infrastructure/persistence/mongoose/permission/permission.repository';
import { SeedGrantRepository } from '../src/infrastructure/persistence/mongoose/seed-grant/seed-grant.repository';
import { TransactionalRbacSeeder } from '../src/bootstrap/transactional-rbac.seeder';

it('commits the role and outbox event together and rolls both back after flushing', async () => {
  class TestModule {}
  Module({
    imports: [
      CqrsModule.forRoot(),
      EventPublishModule.forRoot(),
      EventPublishModule.forFeature([
        CatalogSyncedEvent,
        RolesChangedEvent,
        UserRolesChangedEvent,
      ]),
      DatabaseModule.forRoot({
        uri: process.env.AUTHORIZATION_TEST_MONGO_URI,
        dbName: `authz_events_${randomUUID().replaceAll('-', '')}`,
      }),
      DatabaseModule.forFeature([
        RoleRepository,
        UserRoleRepository,
        PermissionRepository,
        SeedGrantRepository,
      ]),
    ],
  })(TestModule);
  let app: INestApplicationContext | undefined;
  let connection: DatabaseConnection | undefined;
  try {
    app = await NestFactory.createApplicationContext(TestModule, {
      logger: false,
      abortOnError: false,
    });
    connection = app.get(getDatabaseConnectionToken());
    const uow = app.get(UnitOfWork);
    const guard = {
      require: jest.fn().mockResolvedValue({ userId: 'admin' }),
    } as unknown as AuthorizationGuard;
    const handler = new NestCreateRoleHandler(
      app.get(RoleRepository),
      app.get(UserRoleRepository),
      guard,
      uow,
      new AuthorizationEventPublisher(app.get(EventBus)),
    );
    await handler.execute(
      new CreateRoleCommand({ key: 'committed', name: 'Committed' }),
    );
    expect(
      await connection!
        .collection(OUTBOX_COLLECTION)
        .findOne({ routingKey: 'authorization.roles_changed' }),
    ).toMatchObject({
      envelope: { data: { roleKey: 'committed', change: 'created' } },
    });
    await expect(
      uow.run(async () => {
        await handler.execute(
          new CreateRoleCommand({ key: 'aborted', name: 'Aborted' }),
        );
        uow.beforeCommit(async () => {
          expect(
            await connection!
              .collection(OUTBOX_COLLECTION)
              .countDocuments({}, { session: uow.currentSession() }),
          ).toBe(2);
          throw new Error('abort after flush');
        });
      }),
    ).rejects.toThrow('abort after flush');
    expect(
      await connection!.collection('roles').findOne({ key: 'aborted' }),
    ).toBeNull();
    expect(
      await connection!.collection(OUTBOX_COLLECTION).countDocuments(),
    ).toBe(1);
    const previous = process.env.BOOTSTRAP_ADMIN_USER_ID;
    process.env.BOOTSTRAP_ADMIN_USER_ID = 'bootstrap-user';
    try {
      const seeder = new TransactionalRbacSeeder(
        app.get(PermissionRepository),
        app.get(RoleRepository),
        app.get(UserRoleRepository),
        app.get(SeedGrantRepository),
        uow,
        app.get(EventBus),
      );
      await seeder.seed();
      const rows = await connection!
        .collection(OUTBOX_COLLECTION)
        .find({})
        .toArray();
      expect(rows.map((row) => row.routingKey).sort()).toEqual([
        'authorization.catalog_synced',
        'authorization.roles_changed',
        'authorization.user_roles_changed',
      ]);
      expect(
        rows.find((row) => row.routingKey === 'authorization.catalog_synced')
          ?.envelope.data,
      ).toEqual({});
      expect(
        rows.find(
          (row) => row.routingKey === 'authorization.user_roles_changed',
        )?.envelope.data,
      ).toEqual({ userId: 'bootstrap-user' });
      await seeder.seed();
      expect(
        await connection!.collection(OUTBOX_COLLECTION).countDocuments(),
      ).toBe(3);
    } finally {
      if (previous === undefined) delete process.env.BOOTSTRAP_ADMIN_USER_ID;
      else process.env.BOOTSTRAP_ADMIN_USER_ID = previous;
    }
  } finally {
    if (connection) await connection.dropDatabase();
    if (app) await app.close();
  }
});
