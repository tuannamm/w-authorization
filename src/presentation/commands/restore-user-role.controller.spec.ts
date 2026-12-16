import { EventBus } from '@nestjs/cqrs';
import type { ConsumedCommandEnvelope } from '@lib-infrastructure/events';
import type { UserRoleRepositoryPort } from '../../application/ports/user-role-repository.port';
import type { RoleRepositoryPort } from '../../application/ports/role-repository.port';
import { RestoreUserRoleController } from './restore-user-role.controller';

it('restores only a missing assignment and skips an existing one', async () => {
  const users = {
    findByUserId: jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ roleKey: 'other' }),
    assignIfMissing: jest.fn().mockResolvedValue(true),
  };
  const roles = { findByKey: jest.fn().mockResolvedValue({ key: 'reviewer' }) };
  const publish = jest.fn();
  const controller = new RestoreUserRoleController(
    users as unknown as UserRoleRepositoryPort,
    roles as unknown as RoleRepositoryPort,
    { publish } as unknown as EventBus,
    {} as never,
  );
  const envelope = {
    data: { userId: 'u', roleId: 'reviewer' },
    actor: { type: 'system', id: 'sender' },
    correlationId: 'workflow',
    causationId: 'attempt',
  } as ConsumedCommandEnvelope<{ userId: string; roleId: string }>;
  await controller.restore(envelope);
  await controller.restore(envelope);
  expect(users.assignIfMissing).toHaveBeenCalledTimes(1);
  expect(publish.mock.calls[1][0]).toMatchObject({
    data: { ok: true, alreadyDone: false },
    correlationId: 'workflow',
    causationId: 'attempt',
  });
  expect(publish.mock.calls[2][0]).toMatchObject({
    data: { ok: true, skipped: 'ROLE_ALREADY_ASSIGNED' },
  });
});

it('replays the stored result after expiry without accessing roles', async () => {
  const users = { findByUserId: jest.fn() };
  const receipts = {
    find: jest.fn().mockResolvedValue({ ok: true, alreadyDone: false }),
    claim: jest.fn(),
    finish: jest.fn(),
  };
  const publish = jest.fn();
  const controller = new RestoreUserRoleController(
    users as unknown as UserRoleRepositoryPort,
    {} as RoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.restore({
    data: {
      userId: 'u',
      roleId: 'r',
      operationKey: 'key',
      expiresAt: '2000-01-01T00:00:00.000Z',
    },
    correlationId: 'workflow',
    causationId: 'new-attempt',
  } as ConsumedCommandEnvelope<{
    userId: string;
    roleId: string;
    operationKey: string;
    expiresAt: string;
  }>);
  expect(users.findByUserId).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  expect(publish.mock.calls[0][0]).toMatchObject({
    causationId: 'new-attempt',
    data: { ok: true, alreadyDone: false },
  });
});

it('claims and finishes a receipt when restoring a missing role with operationKey', async () => {
  const users = {
    findByUserId: jest.fn().mockResolvedValue(null),
    assignIfMissing: jest.fn().mockResolvedValue(true),
  };
  const roles = { findByKey: jest.fn().mockResolvedValue({ key: 'reviewer' }) };
  const receipts = {
    find: jest.fn().mockResolvedValue(undefined),
    claim: jest.fn().mockResolvedValue(undefined),
    finish: jest.fn().mockResolvedValue(undefined),
  };
  const publish = jest.fn();
  const controller = new RestoreUserRoleController(
    users as unknown as UserRoleRepositoryPort,
    roles as unknown as RoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.restore({
    data: {
      userId: 'u',
      roleId: 'reviewer',
      operationKey: 'restore-key',
      expiresAt: '2099-01-01T00:00:00.000Z',
    },
    actor: { type: 'system', id: 'sender' },
    correlationId: 'workflow',
    causationId: 'attempt-1',
  } as ConsumedCommandEnvelope<{
    userId: string;
    roleId: string;
    operationKey: string;
    expiresAt: string;
  }>);
  expect(receipts.find).toHaveBeenCalledWith(
    'restore-key',
    'authorization.restore_user_role',
  );
  expect(receipts.claim).toHaveBeenCalledWith(
    'restore-key',
    'authorization.restore_user_role',
  );
  expect(users.assignIfMissing).toHaveBeenCalledWith('u', 'reviewer', 'sender');
  expect(receipts.finish).toHaveBeenCalledWith('restore-key', {
    ok: true,
    alreadyDone: false,
  });
  expect(publish.mock.calls.map(([event]) => event.data)).toEqual([
    { userId: 'u' },
    { ok: true, alreadyDone: false },
  ]);
});

it('rejects expired restore with operationKey and no receipt and records the receipt', async () => {
  const users = { findByUserId: jest.fn(), assignIfMissing: jest.fn() };
  const roles = { findByKey: jest.fn() };
  const receipts = {
    find: jest.fn().mockResolvedValue(undefined),
    claim: jest.fn(),
    finish: jest.fn(),
  };
  const publish = jest.fn();
  const controller = new RestoreUserRoleController(
    users as unknown as UserRoleRepositoryPort,
    roles as unknown as RoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.restore({
    data: {
      userId: 'u',
      roleId: 'reviewer',
      operationKey: 'restore-key',
      expiresAt: '2000-01-01T00:00:00.000Z',
    },
    actor: { type: 'system', id: 'sender' },
    correlationId: 'workflow',
    causationId: 'attempt-expired',
  } as ConsumedCommandEnvelope<{
    userId: string;
    roleId: string;
    operationKey: string;
    expiresAt: string;
  }>);
  expect(users.findByUserId).not.toHaveBeenCalled();
  expect(roles.findByKey).not.toHaveBeenCalled();
  expect(receipts.claim).toHaveBeenCalled();
  expect(receipts.finish).toHaveBeenCalledWith(expect.any(String), { ok: false, error: { code: 'EXPIRED', message: 'Command expired' } });
  expect(publish.mock.calls[0][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt-expired',
    data: {
      ok: false,
      error: { code: 'EXPIRED', message: 'Command expired' },
    },
  });
});

it('skips restore when the target role no longer exists and finishes the receipt', async () => {
  const users = {
    findByUserId: jest.fn().mockResolvedValue(null),
    assignIfMissing: jest.fn(),
  };
  const roles = { findByKey: jest.fn().mockResolvedValue(null) };
  const receipts = {
    find: jest.fn().mockResolvedValue(undefined),
    claim: jest.fn().mockResolvedValue(undefined),
    finish: jest.fn().mockResolvedValue(undefined),
  };
  const publish = jest.fn();
  const controller = new RestoreUserRoleController(
    users as unknown as UserRoleRepositoryPort,
    roles as unknown as RoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.restore({
    data: {
      userId: 'u',
      roleId: 'deleted-role',
      operationKey: 'restore-missing',
    },
    actor: { type: 'system', id: 'sender' },
    correlationId: 'workflow',
    causationId: 'attempt-missing',
  } as ConsumedCommandEnvelope<{
    userId: string;
    roleId: string;
    operationKey: string;
  }>);
  expect(users.assignIfMissing).not.toHaveBeenCalled();
  expect(receipts.finish).toHaveBeenCalledWith('restore-missing', {
    ok: true,
    skipped: 'ROLE_NOT_FOUND',
  });
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish.mock.calls[0][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt-missing',
    data: { ok: true, skipped: 'ROLE_NOT_FOUND' },
  });
});

it('skips restore without emitting UserRolesChangedEvent when assignIfMissing loses a race', async () => {
  const users = {
    findByUserId: jest.fn().mockResolvedValue(null),
    assignIfMissing: jest.fn().mockResolvedValue(false),
  };
  const roles = { findByKey: jest.fn().mockResolvedValue({ key: 'reviewer' }) };
  const publish = jest.fn();
  const controller = new RestoreUserRoleController(
    users as unknown as UserRoleRepositoryPort,
    roles as unknown as RoleRepositoryPort,
    { publish } as unknown as EventBus,
    {} as never,
  );
  await controller.restore({
    data: { userId: 'u', roleId: 'reviewer' },
    actor: { type: 'system', id: 'sender' },
    correlationId: 'workflow',
    causationId: 'attempt-race',
  } as ConsumedCommandEnvelope<{ userId: string; roleId: string }>);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish.mock.calls[0][0]).toMatchObject({
    data: { ok: true, skipped: 'ROLE_ALREADY_ASSIGNED' },
  });
});
