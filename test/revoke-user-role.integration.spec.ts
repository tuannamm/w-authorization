import { createTestIndexes } from '@lib-infrastructure/jest-preset/test-infra';
import { AUTHORIZATION_TEST_INDEXES } from './index-specs';
import { RestoreUserRoleController } from '../src/presentation/commands/restore-user-role.controller';
import { RestoreUserRoleResultEvent } from '../src/infrastructure/events/restore-user-role-result.event';
import { RoleRepository } from '../src/infrastructure/persistence/mongoose/role/role.repository';
import { ROLE_REPOSITORY } from '../src/bootstrap/tokens';
import { OperationReceiptsModule } from '../src/infrastructure/operation-receipts';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CqrsModule } from '@nestjs/cqrs';
import {
  ClientProxyFactory,
  Transport,
  type MicroserviceOptions,
} from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { AuthorizationGatewayRpcModule } from '../src/presentation/tcp/gateway-rpc.module';
import { CanRevokeRoleController } from '../src/presentation/tcp/can-revoke-role.controller';
import {
  DatabaseModule,
  getDatabaseConnectionToken,
  type DatabaseConnection,
} from '@lib-infrastructure/database';
import {
  EventConsumeModule,
  EventPublishModule,
} from '@lib-infrastructure/events';
import {
  RabbitMQModule,
  RabbitMQService,
  startRabbitMQ,
} from '@lib-infrastructure/rabbitmq';
import { UserRoleRepository } from '../src/infrastructure/persistence/mongoose/user-role/user-role.repository';
import { RevokeUserRoleController } from '../src/presentation/commands/revoke-user-role.controller';
import { USER_ROLE_REPOSITORY } from '../src/bootstrap/tokens';
import { RevokeUserRoleResultEvent } from '../src/infrastructure/events/revoke-user-role-result.event';
import {
  UserRolesChangedEvent,
  RolesChangedEvent,
  CatalogSyncedEvent,
} from '../src/infrastructure/events/authorization.events';

it('consumes role revocation over RabbitMQ and commits correlated idempotent results to Mongo', async () => {
  const previous = process.env.SERVICE_NAME;
  process.env.SERVICE_NAME = 'w-authorization';
  const queue = `authorization-test-${randomUUID()}`;
  @Module({
    imports: [
      OperationReceiptsModule,
      CqrsModule.forRoot(),
      AuthorizationGatewayRpcModule,
      DatabaseModule.forRoot({
        uri: process.env.AUTHORIZATION_TEST_MONGO_URI,
        dbName: `auth_command_${randomUUID().replaceAll('-', '')}`,
      }),
      DatabaseModule.forFeature([UserRoleRepository, RoleRepository]),
      RabbitMQModule.forRoot({
        uri: process.env.AUTHORIZATION_TEST_RABBITMQ_URI,
        queue,
        exchange: `authorization-events-${randomUUID()}`,
        retryDelaysMs: [],
      }),
      EventPublishModule.forRoot({ relay: { intervalMs: 60000 } }),
      EventPublishModule.forFeature([
        UserRolesChangedEvent,
        RolesChangedEvent,
        CatalogSyncedEvent,
        RevokeUserRoleResultEvent,
        RestoreUserRoleResultEvent,
      ]),
      EventConsumeModule.forRoot(),
    ],
    controllers: [
      RevokeUserRoleController,
      CanRevokeRoleController,
      RestoreUserRoleController,
    ],
    providers: [
      { provide: USER_ROLE_REPOSITORY, useExisting: UserRoleRepository },
      { provide: ROLE_REPOSITORY, useExisting: RoleRepository },
    ],
  })
  class TestApp {}
  const app = await NestFactory.create(TestApp, {
    logger: false,
    abortOnError: false,
  });
  let db: DatabaseConnection | undefined;
  const tcp = app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.TCP,
    options: { host: '127.0.0.1', port: 0 },
  });
  try {
    await app.init();
    await startRabbitMQ(app);
    await tcp.listen();
    db = app.get(getDatabaseConnectionToken());
    await createTestIndexes(db, AUTHORIZATION_TEST_INDEXES);
    const receiptIndexes = await db.collection('operation_receipts').indexes();
    expect(
      receiptIndexes.some(
        (idx) =>
          idx.name === 'operation_receipts_createdAt' &&
          idx.key?.createdAt === 1,
      ),
    ).toBe(true);
    await app.get(UserRoleRepository).assign('user', 'reviewer', 'admin');
    await app.get(UserRoleRepository).assign('last-admin', 'admin', 'admin');
    const address = tcp
      .unwrap<import('node:net').Server>()
      .address() as import('node:net').AddressInfo;
    const client = ClientProxyFactory.create({
      transport: Transport.TCP,
      options: { host: '127.0.0.1', port: address.port },
    });
    try {
      expect(
        await firstValueFrom(
          client.send('authorization.users.canRevokeRole', {
            userId: 'last-admin',
          }),
        ),
      ).toEqual({ ok: false, reason: 'LAST_ADMIN_PROTECTED' });
      expect(
        await firstValueFrom(
          client.send('authorization.users.canRevokeRole', { userId: 'user' }),
        ),
      ).toEqual({ ok: true });
      expect(
        await app.get(UserRoleRepository).findByUserId('last-admin'),
      ).toMatchObject({ roleKey: 'admin' });
    } finally {
      client.close();
    }
    const rabbit = app.get(RabbitMQService);
    const outbox = db.collection('event_outbox');
    for (const pattern of ['authorization.revoke_user_role', 'authorization.restore_user_role']) {
      const key = `race-${pattern}`;
      const session = await db.startSession();
      try {
        session.startTransaction();
        expect(await db.collection('operation_receipts').findOne({ _id: key as never }, { session })).toBeNull();
        await db.collection('user_roles').updateOne({ userId: 'user' }, { $set: { roleKey: 'race-role' } }, { session });
        await rabbit.publishCommand({
          id: randomUUID(), pattern, version: 1, source: 'sender', target: 'w-authorization',
          occurredAt: new Date().toISOString(), correlationId: key, causationId: randomUUID(),
          actor: { type: 'system', id: 'sender' },
          data: { userId: 'user', roleId: 'reviewer', operationKey: key, expiresAt: '2000-01-01T00:00:00.000Z' },
        }, { queue });
        const limit = Date.now() + 10000;
        while (!(await outbox.findOne({ 'envelope.correlationId': key })) && Date.now() < limit)
          await new Promise((resolve) => setTimeout(resolve, 30));
        expect(await outbox.findOne({ 'envelope.correlationId': key })).toMatchObject({ envelope: { data: { ok: false, error: { code: 'EXPIRED' } } } });
        await expect(db.collection('operation_receipts').insertOne({ _id: key as never }, { session })).rejects.toThrow();
        await session.abortTransaction();
        expect(await app.get(UserRoleRepository).findByUserId('user')).toMatchObject({ roleKey: 'reviewer' });
      } finally {
        await session.endSession();
      }
    }
    await rabbit.publishCommand(
      {
        id: randomUUID(),
        pattern: 'authorization.revoke_user_role',
        version: 1,
        source: 'sender',
        target: 'w-authorization',
        occurredAt: new Date().toISOString(),
        correlationId: 'expired-workflow',
        causationId: '11111111-1111-4111-8111-111111111111',
        actor: { type: 'system', id: 'sender' },
        data: { userId: 'user', expiresAt: '2000-01-01T00:00:00.000Z' },
      },
      { queue },
    );
    const expiryDeadline = Date.now() + 10000;
    while (
      !(await outbox.findOne({
        'envelope.correlationId': 'expired-workflow',
      })) &&
      Date.now() < expiryDeadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      await outbox.findOne({ 'envelope.correlationId': 'expired-workflow' }),
    ).toMatchObject({
      envelope: {
        causationId: '11111111-1111-4111-8111-111111111111',
        data: { ok: false, error: { code: 'EXPIRED' } },
      },
    });
    expect(
      await app.get(UserRoleRepository).findByUserId('user'),
    ).toMatchObject({ roleKey: 'reviewer' });
    for (let count = 1; count <= 2; count++) {
      await rabbit.publishCommand(
        {
          id: randomUUID(),
          pattern: 'authorization.revoke_user_role',
          version: 1,
          source: 'sender',
          target: 'w-authorization',
          occurredAt: new Date().toISOString(),
          correlationId: 'workflow',
          causationId: '11111111-1111-4111-8111-111111111111',
          actor: { type: 'system', id: 'sender' },
          data: { userId: 'user', expiresAt: '2099-01-01T00:00:00.000Z' },
        },
        { queue },
      );
      const deadline = Date.now() + 10000;
      while (
        (await outbox.countDocuments({
          routingKey: 'authorization.revoke_user_role_result',
          'envelope.correlationId': 'workflow',
        })) < count &&
        Date.now() < deadline
      )
        await new Promise((resolve) => setTimeout(resolve, 30));
      expect(
        await outbox.countDocuments({
          routingKey: 'authorization.revoke_user_role_result',
          'envelope.correlationId': 'workflow',
        }),
      ).toBe(count);
    }
    const results = await outbox
      .find({
        routingKey: 'authorization.revoke_user_role_result',
        'envelope.correlationId': 'workflow',
      })
      .sort({ createdAt: 1 })
      .toArray();
    expect(results.map((r) => r.envelope.data)).toEqual([
      { ok: true, alreadyDone: false, previousRoleId: 'reviewer' },
      { ok: true, alreadyDone: true },
    ]);
    expect(
      results.every(
        (r) =>
          r.envelope.correlationId === 'workflow' &&
          r.envelope.causationId === '11111111-1111-4111-8111-111111111111',
      ),
    ).toBe(true);
    expect(await app.get(UserRoleRepository).findByUserId('user')).toBeNull();
    await app.get(RoleRepository).insert({
      key: 'reviewer',
      name: 'Reviewer',
      kind: 'custom',
      permissionKeys: [],
    });
    const sendRestore = (expiresAt: string, key: string) =>
      rabbit.publishCommand(
        {
          id: randomUUID(),
          pattern: 'authorization.restore_user_role',
          version: 1,
          source: 'sender',
          target: 'w-authorization',
          occurredAt: new Date().toISOString(),
          correlationId: 'restore-workflow',
          causationId: randomUUID(),
          actor: { type: 'system', id: 'sender' },
          data: {
            userId: 'user',
            roleId: 'reviewer',
            operationKey: key,
            expiresAt,
          },
        },
        { queue },
      );
    await Promise.all([
      sendRestore('2099-01-01T00:00:00.000Z', 'restore-key'),
      sendRestore('2099-01-01T00:00:00.000Z', 'restore-key'),
    ]);
    let deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-workflow',
      })) < 2 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    await sendRestore('2000-01-01T00:00:00.000Z', 'restore-key');
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-workflow',
      })) < 3 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    const restored = await outbox
      .find({ routingKey: 'authorization.restore_user_role_result', 'envelope.correlationId': 'restore-workflow' })
      .toArray();
    expect(restored).toHaveLength(3);
    expect(restored.map((row) => row.envelope.data)).toEqual(
      Array(3).fill({ ok: true, alreadyDone: false }),
    );
    expect(new Set(restored.map((row) => row.envelope.causationId)).size).toBe(
      3,
    );
    expect(
      await app.get(UserRoleRepository).findByUserId('user'),
    ).toMatchObject({ roleKey: 'reviewer' });
    await sendRestore('2099-01-01T00:00:00.000Z', 'restore-other-key');
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-workflow',
      })) < 4 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      await outbox.findOne({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-workflow',
        'envelope.data.skipped': 'ROLE_ALREADY_ASSIGNED',
      }),
    ).not.toBeNull();

    expect(
      await outbox.countDocuments({
        routingKey: 'authorization.user_roles_changed',
      }),
    ).toBe(2);

    // 1. Revoke with operationKey: concurrent + expired replay returns original previousRoleId.
    await app
      .get(UserRoleRepository)
      .assign('receipt-user', 'reviewer', 'admin');
    const sendRevokeWithKey = (expiresAt: string, causationId: string) =>
      rabbit.publishCommand(
        {
          id: randomUUID(),
          pattern: 'authorization.revoke_user_role',
          version: 1,
          source: 'sender',
          target: 'w-authorization',
          occurredAt: new Date().toISOString(),
          correlationId: 'revoke-receipt-workflow',
          causationId,
          actor: { type: 'system', id: 'sender' },
          data: {
            userId: 'receipt-user',
            operationKey: 'revoke-receipt-key',
            expiresAt,
          },
        },
        { queue },
      );
    await Promise.all([
      sendRevokeWithKey('2099-01-01T00:00:00.000Z', randomUUID()),
      sendRevokeWithKey('2099-01-01T00:00:00.000Z', randomUUID()),
    ]);
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.revoke_user_role_result',
        'envelope.correlationId': 'revoke-receipt-workflow',
      })) < 2 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    await sendRevokeWithKey('2000-01-01T00:00:00.000Z', randomUUID());
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.revoke_user_role_result',
        'envelope.correlationId': 'revoke-receipt-workflow',
      })) < 3 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    const revokeReceiptResults = await outbox
      .find({
        routingKey: 'authorization.revoke_user_role_result',
        'envelope.correlationId': 'revoke-receipt-workflow',
      })
      .toArray();
    expect(revokeReceiptResults).toHaveLength(3);
    expect(revokeReceiptResults.map((row) => row.envelope.data)).toEqual(
      Array(3).fill({
        ok: true,
        alreadyDone: false,
        previousRoleId: 'reviewer',
      }),
    );
    expect(
      new Set(revokeReceiptResults.map((row) => row.envelope.causationId)).size,
    ).toBe(3);
    expect(
      await app.get(UserRoleRepository).findByUserId('receipt-user'),
    ).toBeNull();
    expect(
      await outbox.countDocuments({
        routingKey: 'authorization.user_roles_changed',
        'envelope.data.userId': 'receipt-user',
      }),
    ).toBe(1);
    expect(
      await db
        .collection('operation_receipts')
        .findOne({ _id: 'revoke-receipt-key' as never }),
    ).toMatchObject({
      _id: 'revoke-receipt-key',
      operationKey: 'revoke-receipt-key',
      command: 'authorization.revoke_user_role',
      resultPayload: {
        ok: true,
        alreadyDone: false,
        previousRoleId: 'reviewer',
      },
      createdAt: expect.any(Date),
    });

    // 2. Expired restore writes a receipt and subsequent attempts replay the rejection.
    await rabbit.publishCommand(
      {
        id: randomUUID(),
        pattern: 'authorization.restore_user_role',
        version: 1,
        source: 'sender',
        target: 'w-authorization',
        occurredAt: new Date().toISOString(),
        correlationId: 'restore-expiry-workflow',
        causationId: randomUUID(),
        actor: { type: 'system', id: 'sender' },
        data: {
          userId: 'expired-restore-user',
          roleId: 'reviewer',
          operationKey: 'restore-after-expiry',
          expiresAt: '2000-01-01T00:00:00.000Z',
        },
      },
      { queue },
    );
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-expiry-workflow',
      })) < 1 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      await outbox.findOne({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-expiry-workflow',
      }),
    ).toMatchObject({
      envelope: { data: { ok: false, error: { code: 'EXPIRED' } } },
    });
    expect(
      await db
        .collection('operation_receipts')
        .findOne({ _id: 'restore-after-expiry' as never }),
    ).toMatchObject({ resultPayload: { ok: false, error: { code: 'EXPIRED' } } });
    expect(
      await app.get(UserRoleRepository).findByUserId('expired-restore-user'),
    ).toBeNull();
    await rabbit.publishCommand(
      {
        id: randomUUID(),
        pattern: 'authorization.restore_user_role',
        version: 1,
        source: 'sender',
        target: 'w-authorization',
        occurredAt: new Date().toISOString(),
        correlationId: 'restore-expiry-workflow',
        causationId: randomUUID(),
        actor: { type: 'system', id: 'sender' },
        data: {
          userId: 'expired-restore-user',
          roleId: 'reviewer',
          operationKey: 'restore-after-expiry',
          expiresAt: '2099-01-01T00:00:00.000Z',
        },
      },
      { queue },
    );
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-expiry-workflow',
      })) < 2 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      await outbox.findOne({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'restore-expiry-workflow',
        'envelope.data.ok': false,
      }),
    ).toMatchObject({
      envelope: { data: { ok: false, error: { code: 'EXPIRED' } } },
    });
    expect(
      await app.get(UserRoleRepository).findByUserId('expired-restore-user'),
    ).toBeNull();
    expect(
      await db
        .collection('operation_receipts')
        .findOne({ _id: 'restore-after-expiry' as never }),
    ).toMatchObject({
      _id: 'restore-after-expiry',
      command: 'authorization.restore_user_role',
      resultPayload: { ok: false, error: { code: 'EXPIRED' } },
    });

    // 3. Restore with missing roleId skips with ROLE_NOT_FOUND.
    await rabbit.publishCommand(
      {
        id: randomUUID(),
        pattern: 'authorization.restore_user_role',
        version: 1,
        source: 'sender',
        target: 'w-authorization',
        occurredAt: new Date().toISOString(),
        correlationId: 'missing-role-workflow',
        causationId: randomUUID(),
        actor: { type: 'system', id: 'sender' },
        data: {
          userId: 'missing-role-user',
          roleId: 'nonexistent-role',
          operationKey: 'restore-missing-role',
          expiresAt: '2099-01-01T00:00:00.000Z',
        },
      },
      { queue },
    );
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'missing-role-workflow',
      })) < 1 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      await outbox.findOne({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'missing-role-workflow',
      }),
    ).toMatchObject({
      envelope: { data: { ok: true, skipped: 'ROLE_NOT_FOUND' } },
    });
    expect(
      await app.get(UserRoleRepository).findByUserId('missing-role-user'),
    ).toBeNull();
    expect(
      await outbox.countDocuments({
        routingKey: 'authorization.user_roles_changed',
        'envelope.data.userId': 'missing-role-user',
      }),
    ).toBe(0);

    // 4. Restore when user already has another stored role skips and preserves existing role.
    await app
      .get(UserRoleRepository)
      .assign('existing-role-user', 'admin', 'admin');
    await rabbit.publishCommand(
      {
        id: randomUUID(),
        pattern: 'authorization.restore_user_role',
        version: 1,
        source: 'sender',
        target: 'w-authorization',
        occurredAt: new Date().toISOString(),
        correlationId: 'existing-role-workflow',
        causationId: randomUUID(),
        actor: { type: 'system', id: 'sender' },
        data: {
          userId: 'existing-role-user',
          roleId: 'reviewer',
          operationKey: 'restore-existing-user',
          expiresAt: '2099-01-01T00:00:00.000Z',
        },
      },
      { queue },
    );
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'existing-role-workflow',
      })) < 1 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      await outbox.findOne({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'existing-role-workflow',
      }),
    ).toMatchObject({
      envelope: { data: { ok: true, skipped: 'ROLE_ALREADY_ASSIGNED' } },
    });
    expect(
      await app.get(UserRoleRepository).findByUserId('existing-role-user'),
    ).toMatchObject({ roleKey: 'admin' });
    expect(
      await outbox.countDocuments({
        routingKey: 'authorization.user_roles_changed',
        'envelope.data.userId': 'existing-role-user',
      }),
    ).toBe(0);

    // 5. Duplicate delivery of the same command id is deduplicated by event_inbox.
    const duplicateCmd = {
      id: randomUUID(),
      pattern: 'authorization.restore_user_role',
      version: 1,
      source: 'sender',
      target: 'w-authorization',
      occurredAt: new Date().toISOString(),
      correlationId: 'inbox-dedup-workflow',
      causationId: randomUUID(),
      actor: { type: 'system' as const, id: 'sender' },
      data: {
        userId: 'inbox-user',
        roleId: 'reviewer',
        operationKey: 'inbox-dedup-key',
        expiresAt: '2099-01-01T00:00:00.000Z',
      },
    };
    await rabbit.publishCommand(duplicateCmd, { queue });
    await rabbit.publishCommand(duplicateCmd, { queue });
    deadline = Date.now() + 10000;
    while (
      (await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'inbox-dedup-workflow',
      })) < 1 &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(
      await outbox.countDocuments({
        routingKey: 'authorization.restore_user_role_result',
        'envelope.correlationId': 'inbox-dedup-workflow',
      }),
    ).toBe(1);
    expect(
      await db
        .collection('event_inbox')
        .countDocuments({ _id: `w-authorization:${duplicateCmd.id}` as never }),
    ).toBe(1);
  } finally {
    if (db) await db.dropDatabase();
    await app.close();
    if (previous === undefined) delete process.env.SERVICE_NAME;
    else process.env.SERVICE_NAME = previous;
  }
}, 30000);
