import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from '@jest/globals';

// Uses the isolated MongoDB fixture and imports TypeScript source.
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const {
  DatabaseModule,
  getDatabaseConnectionToken,
} = require('@lib-infrastructure/database');
const { createTestIndexes } = require('@lib-infrastructure/jest-preset/test-infra');
const { AUTHORIZATION_TEST_INDEXES } = require('./index-specs.ts');
const source = '../src/';
const { RoleRepository } = require(
  `${source}infrastructure/persistence/mongoose/role/role.repository.ts`,
);
const { PermissionRepository } = require(
  `${source}infrastructure/persistence/mongoose/permission/permission.repository.ts`,
);
const { UserRoleRepository } = require(
  `${source}infrastructure/persistence/mongoose/user-role/user-role.repository.ts`,
);
const { SeedGrantRepository } = require(
  `${source}infrastructure/persistence/mongoose/seed-grant/seed-grant.repository.ts`,
);
const { RbacSeeder } = require(`${source}bootstrap/rbac.seeder.ts`);
const { SEED_ROLES } = require(`${source}domain/catalog/default-roles.ts`);
const { PERMISSION_CATALOG } = require(
  `${source}domain/catalog/permission-catalog.ts`,
);

const URI =
  process.env.AUTHORIZATION_TEST_MONGO_URI ??
  'mongodb://admin:admin123@localhost:27017/?authSource=admin';

async function withDatabase(run) {
  const dbName = `authorization_test_${randomUUID().replaceAll('-', '')}`;
  class TestModule {}
  Module({
    imports: [
      DatabaseModule.forRoot({
        uri: URI,
        dbName,
        serverSelectionTimeoutMS: 2000,
      }),
      DatabaseModule.forFeature([
        RoleRepository,
        PermissionRepository,
        UserRoleRepository,
        SeedGrantRepository,
      ]),
    ],
  })(TestModule);
  const app = await NestFactory.createApplicationContext(TestModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    await createTestIndexes(
      app.get(getDatabaseConnectionToken()),
      AUTHORIZATION_TEST_INDEXES,
    );
    await run({
      roles: app.get(RoleRepository),
      permissions: app.get(PermissionRepository),
      userRoles: app.get(UserRoleRepository),
      seedGrants: app.get(SeedGrantRepository),
    });
  } finally {
    await app.get(getDatabaseConnectionToken()).dropDatabase();
    await app.close();
  }
}

const role = (key, kind = 'custom', permissionKeys = []) => ({
  key,
  name: key,
  kind,
  permissionKeys,
});

test('roles: unique key, conflict mapping, system protection', async () => {
  await withDatabase(async ({ roles }) => {
    await roles.insert(role('qa'));
    await assert.rejects(roles.insert(role('qa')), { code: 'ROLE_CONFLICT' });

    await roles.insertIfMissing(role('admin', 'system'));
    assert.equal(await roles.update('admin', { name: 'x' }), null);
    assert.equal(await roles.addPermissions('admin', ['users:read']), null);
    assert.equal(await roles.removePermissions('admin', ['users:read']), null);
    assert.equal(await roles.delete('admin'), false);

    await roles.insertIfMissing(role('member', 'default'));
    assert.equal(
      await roles.delete('member'),
      false,
      'default roles are not deletable',
    );
    assert.equal(
      (await roles.update('member', { name: 'Staff' })).name,
      'Staff',
    );
    await roles.update('qa', { description: 'about qa' });
    assert.equal((await roles.findByKey('qa')).description, 'about qa');
    const cleared = await roles.update('qa', { description: '' });
    assert.equal(cleared.description, undefined, 'empty description is unset');
    assert.equal(cleared.name, 'qa');
    assert.equal(
      await roles.model.countDocuments({
        key: 'qa',
        description: { $exists: true },
      }),
      0,
    );
    assert.equal((await roles.update('qa', { name: 'QA 2' })).name, 'QA 2');
    assert.equal(await roles.delete('qa'), true);
    assert.equal(await roles.findByKey('qa'), null);
  });
});

test('roles: concurrent $addToSet / $pull stay correct and idempotent', async () => {
  await withDatabase(async ({ roles }) => {
    await roles.insert(role('qa'));
    const keys = ['users:read', 'roles:read', 'roles:write'];
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        roles.addPermissions('qa', [keys[i % 3], keys[(i + 1) % 3]]),
      ),
    );
    assert.deepEqual(
      [...(await roles.findByKey('qa')).permissionKeys].sort(),
      [...keys].sort(),
    );

    await Promise.all(
      Array.from({ length: 10 }, () =>
        roles.removePermissions('qa', ['users:read', 'roles:read']),
      ),
    );
    assert.deepEqual((await roles.findByKey('qa')).permissionKeys, [
      'roles:write',
    ]);
    assert.equal(await roles.removePermissions('ghost', ['users:read']), null);
  });
});

test('roles: concurrent insertIfMissing creates exactly one and never overwrites', async () => {
  await withDatabase(async ({ roles }) => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        roles.insertIfMissing(role('member', 'default', ['users:read'])),
      ),
    );
    assert.equal(results.filter(Boolean).length, 1);
    await roles.removePermissions('member', ['users:read']);
    assert.equal(
      await roles.insertIfMissing(role('member', 'default', ['users:read'])),
      false,
    );
    assert.deepEqual((await roles.findByKey('member')).permissionKeys, []);
  });
});

test('user_roles: unique userId, concurrent upsert, counts and pagination', async () => {
  await withDatabase(async ({ userRoles }) => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        userRoles.assign('u1', i % 2 ? 'qa' : 'admin', 'root'),
      ),
    );
    assert.ok(
      results.every((r) => r.userId === 'u1' && r.assignedBy === 'root'),
    );
    assert.equal(
      (await userRoles.countByRole('qa')) +
        (await userRoles.countByRole('admin')),
      1,
    );

    for (const id of ['a', 'b', 'c'])
      await userRoles.assign(id, 'member', 'root');
    assert.deepEqual(await userRoles.countsByRole(), {
      ...((await userRoles.countByRole('admin')) ? { admin: 1 } : { qa: 1 }),
      member: 3,
    });
    const page2 = await userRoles.listByRole('member', 2, 2);
    assert.equal(page2.total, 3);
    assert.deepEqual(
      page2.items.map((i) => i.userId),
      ['c'],
    );
    assert.match(page2.items[0].assignedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(await userRoles.findByUserId('nobody'), null);
  });
});

test('permissions: sync upserts the catalog and reports removed keys', async () => {
  await withDatabase(async ({ permissions }) => {
    assert.deepEqual(await permissions.sync(PERMISSION_CATALOG), []);
    assert.equal((await permissions.list()).length, PERMISSION_CATALOG.length);
    const smaller = PERMISSION_CATALOG.slice(1);
    assert.deepEqual(await permissions.sync(smaller), [
      PERMISSION_CATALOG[0].key,
    ]);
    assert.equal(await permissions.findByKey(PERMISSION_CATALOG[0].key), null);
    assert.deepEqual(await permissions.sync(smaller), []);
  });
});

test('seeder: concurrent replicas converge; dead catalog keys are pruned from roles', async () => {
  await withDatabase(async ({ roles, permissions, userRoles, seedGrants }) => {
    const seeder = () =>
      new RbacSeeder(permissions, roles, userRoles, seedGrants, 'kc-admin');
    await Promise.all(Array.from({ length: 5 }, () => seeder().seed()));
    assert.deepEqual(
      (await roles.list()).map((r) => r.key),
      SEED_ROLES.map((r) => r.key).sort(),
    );
    assert.equal((await userRoles.findByUserId('kc-admin')).roleKey, 'admin');
    assert.equal((await permissions.list()).length, PERMISSION_CATALOG.length);

    await roles.addPermissions('member', ['users:read', 'legacy:gone']);
    await permissions.sync([
      ...PERMISSION_CATALOG,
      { key: 'legacy:gone', description: 'x' },
    ]);
    await seeder().seed();
    assert.deepEqual((await roles.findByKey('member')).permissionKeys, [
      'users:read',
    ]);
  });
});

test('seeder: removes legacy timesheet approval from existing roles without replaying seed grants', async () => {
  await withDatabase(async ({ roles, permissions, userRoles, seedGrants }) => {
    const seeder = () => new RbacSeeder(permissions, roles, userRoles, seedGrants);
    await seeder().seed();
    await permissions.sync([
      ...PERMISSION_CATALOG,
      { key: 'timesheets:approve', description: 'Retired permission' },
    ]);
    await roles.addPermissions('senior-manager', ['timesheets:approve']);
    await roles.removePermissions('senior-manager', ['projects:create']);
    await roles.insert({
      key: 'custom-reviewer',
      name: 'Custom Reviewer',
      kind: 'custom',
      permissionKeys: ['timesheets:approve', 'users:read'],
    });

    await seeder().seed();
    await seeder().seed();

    assert.equal(await permissions.findByKey('timesheets:approve'), null);
    for (const role of await roles.list())
      assert.ok(!role.permissionKeys.includes('timesheets:approve'));
    const senior = await roles.findByKey('senior-manager');
    assert.ok(!senior.permissionKeys.includes('projects:create'));
    assert.ok(senior.permissionKeys.includes('approvals:decide'));
    assert.deepEqual((await roles.findByKey('custom-reviewer')).permissionKeys, ['users:read']);
    assert.equal(await seedGrants.isApplied('2026-11-resource-permissions'), true);
  });
});

test('seed grant: existing role gets keys once, admin removal survives, concurrent boot applies once', async () => {
  await withDatabase(async ({ roles, permissions, userRoles, seedGrants }) => {
    // senior-manager as it was before the resource permissions existed
    await roles.insertIfMissing({
      key: 'senior-manager',
      name: 'Senior Manager',
      kind: 'default',
      permissionKeys: ['users:read'],
    });
    const seeder = () =>
      new RbacSeeder(permissions, roles, userRoles, seedGrants);
    await Promise.all(Array.from({ length: 5 }, () => seeder().seed()));
    const keys = (await roles.findByKey('senior-manager')).permissionKeys;
    assert.deepEqual(keys.sort(), [
      'approvals:decide',
      'projects:create',
      'projects:manage-all',
      'projects:read-all',
      'timesheets:read-all',
      'users:read',
    ]);
    assert.equal(
      await seedGrants.isApplied('2026-11-resource-permissions'),
      true,
    );
    assert.equal(
      await seedGrants.record('2026-11-resource-permissions'),
      false,
    );
    assert.equal(await seedGrants.isApplied('2026-12-approval-decide'), true);
    assert.equal(await seedGrants.record('2026-12-approval-decide'), false);

    await roles.removePermissions('senior-manager', [
      'projects:create',
      'approvals:decide',
    ]);
    await seeder().seed();
    assert.ok(
      !(await roles.findByKey('senior-manager')).permissionKeys.includes(
        'projects:create',
      ),
    );
    assert.ok(
      !(await roles.findByKey('senior-manager')).permissionKeys.includes(
        'approvals:decide',
      ),
    );

    // two concurrent recorders: exactly one wins
    const wins = await Promise.all([
      seedGrants.record('tmp'),
      seedGrants.record('tmp'),
    ]);
    assert.equal(wins.filter(Boolean).length, 1);
    assert.equal(await seedGrants.isApplied('tmp'), true);
  });
});

test('unavailable storage yields a sanitized error', async () => {
  class OfflineModule {}
  Module({
    imports: [
      DatabaseModule.forRoot({
        uri: 'mongodb://localhost:1/?serverSelectionTimeoutMS=300',
        dbName: 'offline',
        serverSelectionTimeoutMS: 300,
      }),
      DatabaseModule.forFeature([RoleRepository]),
    ],
  })(OfflineModule);
  await assert.rejects(
    NestFactory.createApplicationContext(OfflineModule, {
      logger: false,
      abortOnError: false,
    }),
  );
});

test('listByPermission: real indexed assignments preserve effective grants and keyset pages', async () => {
  const { ListUsersByPermissionHandler } = require(
    `${source}application/queries/access-query.handlers.ts`,
  );
  const { ListUsersByPermissionQuery } = require(
    `${source}application/queries/access.queries.ts`,
  );
  await withDatabase(async ({ roles, userRoles }) => {
    for (const seed of SEED_ROLES) await roles.insertIfMissing(seed);
    await roles.insert(
      role('custom', 'custom', [
        'approvals:decide',
        'approvals:read-all',
        'unknown:key',
      ]),
    );
    for (const [userId, roleKey] of [
      ['z', 'senior-manager'],
      ['a', 'custom'],
      ['m', 'member'],
      ['b', 'senior-manager'],
      ['root', 'admin'],
    ])
      await userRoles.assign(userId, roleKey, 'root');
    const handler = new ListUsersByPermissionHandler(roles, userRoles);
    const list = (input) =>
      handler.execute(new ListUsersByPermissionQuery(input));
    const first = await list({ permission: 'approvals:decide', limit: 2 });
    assert.deepEqual(first, { userIds: ['a', 'b'], nextCursor: 'b' });
    await userRoles.assign('aa', 'custom', 'root');
    assert.deepEqual(
      await list({
        permission: 'approvals:decide',
        limit: 2,
        cursor: first.nextCursor,
      }),
      { userIds: ['z'], nextCursor: null },
    );
    assert.deepEqual(await list({ permission: 'approvals:read-all' }), {
      userIds: ['root'],
      nextCursor: null,
    });
    assert.deepEqual(await list({ permission: 'unknown:key' }), {
      userIds: [],
      nextCursor: null,
    });
    await roles.addPermissions('member', ['approvals:decide']);
    assert.deepEqual(await list({ permission: 'approvals:decide' }), {
      userIds: ['a', 'aa', 'b', 'm', 'z'],
      nextCursor: null,
      includesUnassignedDefaultMembers: true,
    });
    const indexes = await userRoles.model.collection.indexes();
    assert.ok(
      indexes.some(
        (index) =>
          JSON.stringify(index.key) ===
          JSON.stringify({ roleKey: 1, userId: 1 }),
      ),
    );
    const plan = await userRoles.model
      .find({ roleKey: 'custom', userId: { $gt: 'a' } })
      .select({ userId: 1, _id: 0 })
      .sort({ userId: 1 })
      .limit(3)
      .explain('executionStats');
    assert.ok(
      !JSON.stringify(plan.queryPlanner.winningPlan).includes('COLLSCAN'),
    );
    assert.ok(
      !JSON.stringify(plan.queryPlanner.winningPlan).includes('"stage":"SORT"'),
    );
    const aggPlan = await userRoles.model
      .aggregate([
        { $match: { roleKey: { $in: ['custom', 'senior-manager'] }, userId: { $gt: 'a' } } },
        { $group: { _id: '$userId' } },
        { $sort: { _id: 1 } },
        { $limit: 3 },
      ])
      .explain('executionStats');
    assert.ok(JSON.stringify(aggPlan).includes('IXSCAN'));
    assert.ok(!JSON.stringify(aggPlan).includes('COLLSCAN'));
  });
});

test('listUserIdsByRoles: deduplicates across roles, keeps stable keyset pages, and never duplicates under concurrent role reassignment', async () => {
  const { ListUsersByPermissionHandler } = require(
    `${source}application/queries/access-query.handlers.ts`,
  );
  const { ListUsersByPermissionQuery } = require(
    `${source}application/queries/access.queries.ts`,
  );
  await withDatabase(async ({ roles, userRoles }) => {
    for (const seed of SEED_ROLES) await roles.insertIfMissing(seed);
    await roles.insert(
      role('custom-a', 'custom', ['approvals:decide']),
    );
    await roles.insert(
      role('custom-b', 'custom', ['approvals:decide']),
    );
    await roles.insert(
      role('viewer', 'custom', ['users:read']),
    );

    const expectedSteadyUsers = ['u-01', 'u-03', 'u-05', 'u-07'];
    for (const userId of ['u-01', 'u-05']) {
      await userRoles.assign(userId, 'custom-a', 'root');
    }
    for (const userId of ['u-03', 'u-07']) {
      await userRoles.assign(userId, 'senior-manager', 'root');
    }
    // Reassigned user whose role moves concurrently between custom-a and custom-b
    await userRoles.assign('u-04', 'custom-a', 'root');
    // Unrelated role that must never appear
    await userRoles.assign('u-02', 'viewer', 'root');

    const handler = new ListUsersByPermissionHandler(roles, userRoles);

    // Multi-role keyset walk returns distinct sorted userIds with last-item cursor
    const p1 = await handler.execute(
      new ListUsersByPermissionQuery({ permission: 'approvals:decide', limit: 2 }),
    );
    assert.deepEqual(p1, { userIds: ['u-01', 'u-03'], nextCursor: 'u-03' });
    const p2 = await handler.execute(
      new ListUsersByPermissionQuery({
        permission: 'approvals:decide',
        limit: 2,
        cursor: p1.nextCursor,
      }),
    );
    assert.deepEqual(p2, { userIds: ['u-04', 'u-05'], nextCursor: 'u-05' });
    const p3 = await handler.execute(
      new ListUsersByPermissionQuery({
        permission: 'approvals:decide',
        limit: 2,
        cursor: p2.nextCursor,
      }),
    );
    assert.deepEqual(p3, { userIds: ['u-07'], nextCursor: null });

    // Duplicate roleKeys in input do not produce duplicates
    assert.deepEqual(
      await userRoles.listUserIdsByRoles(
        ['custom-a', 'custom-a', 'senior-manager', 'custom-b'],
        10,
      ),
      ['u-01', 'u-03', 'u-04', 'u-05', 'u-07'],
    );

    // Concurrent role reassignments between matching roles while paginating
    let stop = false;
    const reassignLoop = (async () => {
      for (let i = 0; !stop && i < 60; i++) {
        await userRoles.assign(
          'u-04',
          i % 2 === 0 ? 'custom-b' : 'senior-manager',
          'root',
        );
      }
    })();

    try {
      for (let round = 0; round < 30; round++) {
        let cursor: string | undefined;
        const collected: string[] = [];
        while (true) {
          const page = await handler.execute(
            new ListUsersByPermissionQuery({
              permission: 'approvals:decide',
              limit: 2,
              ...(cursor === undefined ? {} : { cursor }),
            }),
          );
          assert.equal(
            new Set(page.userIds).size,
            page.userIds.length,
            `Duplicate userIds in single page: ${JSON.stringify(page.userIds)}`,
          );
          if (cursor !== undefined) {
            for (const id of page.userIds) {
              assert.ok(id > cursor, `Expected ${id} > ${cursor}`);
            }
          }
          for (let i = 1; i < page.userIds.length; i++) {
            assert.ok(page.userIds[i - 1] < page.userIds[i]);
          }
          if (page.nextCursor === null) {
            collected.push(...page.userIds);
            break;
          }
          assert.equal(page.userIds.length, 2);
          assert.equal(page.nextCursor, page.userIds[page.userIds.length - 1]);
          collected.push(...page.userIds);
          cursor = page.nextCursor;
        }
        assert.equal(new Set(collected).size, collected.length);
        for (const steady of expectedSteadyUsers) {
          assert.ok(
            collected.includes(steady),
            `Steady user ${steady} missing from ${JSON.stringify(collected)}`,
          );
        }
      }
    } finally {
      stop = true;
      await reassignLoop;
    }
  });
});

test('listByPermission: ServiceRpcClient calls validated internal TCP RPC against Mongo', async () => {
  const { createServer } = require('node:http');
  const { CqrsModule } = require('@nestjs/cqrs');
  const { Transport } = require('@nestjs/microservices');
  const { ServiceRpcClient } = require('@lib-infrastructure/core');
  const {
    GatewayRpcModule,
  } = require('@lib-infrastructure/gateway-rpc/worker');
  const { AccessController } = require(
    `${source}presentation/tcp/access.controller.ts`,
  );
  const { NestListUsersByPermissionHandler } = require(
    `${source}presentation/cqrs/authorization.handlers.ts`,
  );
  const { ROLE_REPOSITORY, USER_ROLE_REPOSITORY } = require(
    `${source}bootstrap/tokens.ts`,
  );
  await withDatabase(async ({ roles, userRoles }) => {
    for (const seed of SEED_ROLES) await roles.insertIfMissing(seed);
    await userRoles.assign('keycloak-sub', 'senior-manager', 'root');
    class RpcModule {}
    Module({
      imports: [CqrsModule.forRoot(), GatewayRpcModule.forRoot()],
      controllers: [AccessController],
      providers: [
        { provide: ROLE_REPOSITORY, useValue: roles },
        { provide: USER_ROLE_REPOSITORY, useValue: userRoles },
        NestListUsersByPermissionHandler,
      ],
    })(RpcModule);
    const rpc = await NestFactory.createMicroservice(RpcModule, {
      transport: Transport.TCP,
      options: { host: '127.0.0.1', port: 0 },
      logger: false,
    });
    let port: number;
    const registry = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          version: 1,
          instances: [
            {
              id: 'authorization',
              service: 'w-authorization',
              host: '127.0.0.1',
              port,
              patterns: ['authorization.users.listByPermission'],
            },
          ],
        }),
      );
    });
    let activeClient;
    try {
      await rpc.listen();
      port = rpc.unwrap().address().port;
      await new Promise<void>((resolve) =>
        registry.listen(0, '127.0.0.1', resolve),
      );
      activeClient = new ServiceRpcClient({
        registryUrl: `http://127.0.0.1:${registry.address().port}`,
      });
      assert.deepEqual(
        await activeClient.send(
          'w-authorization',
          'authorization.users.listByPermission',
          { permission: 'approvals:decide' },
        ),
        { userIds: ['keycloak-sub'], nextCursor: null },
      );
      await assert.rejects(
        activeClient.send(
          'w-authorization',
          'authorization.users.listByPermission',
          { permission: '  ' },
        ),
      );
      await assert.rejects(
        activeClient.send(
          'w-authorization',
          'authorization.users.listByPermission',
          { permission: 'approvals:decide', limit: 501 },
        ),
      );
    } finally {
      activeClient?.close();
      await rpc.close();
      await new Promise<void>((resolve) => registry.close(resolve));
    }
  });
}, 15000);
