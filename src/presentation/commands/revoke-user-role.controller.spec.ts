import { EventBus } from '@nestjs/cqrs';
import type { ConsumedCommandEnvelope } from '@lib-infrastructure/events';
import type { UserRoleRepositoryPort } from '../../application/ports/user-role-repository.port';
import { RevokeUserRoleController } from './revoke-user-role.controller';

it('revokes once and reports the default fallback on repetition', async () => {
  const roles = {
    findByUserId: jest
      .fn()
      .mockResolvedValueOnce({ roleKey: 'reviewer' })
      .mockResolvedValueOnce(null),
    countByRole: jest.fn().mockResolvedValue(1),
    removeByUserId: jest
      .fn()
      .mockResolvedValueOnce({ roleKey: 'reviewer' })
      .mockResolvedValueOnce(null),
  };
  const publish = jest.fn();
  const controller = new RevokeUserRoleController(
    roles as unknown as UserRoleRepositoryPort,
    { publish } as unknown as EventBus,
    {} as never,
  );
  const envelope = {
    data: { userId: 'u' },
    correlationId: 'workflow',
    causationId: 'attempt',
  } as ConsumedCommandEnvelope<{ userId: string }>;
  await controller.revoke(envelope);
  await controller.revoke(envelope);
  expect(publish.mock.calls.map(([event]) => event.data)).toEqual([
    { userId: 'u' },
    { ok: true, alreadyDone: false, previousRoleId: 'reviewer' },
    { ok: true, alreadyDone: true },
  ]);
  expect(publish.mock.calls[1][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt',
  });
  expect(publish.mock.calls[2][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt',
  });
});

it('preserves the last administrator and returns a business failure', async () => {
  const roles = {
    findByUserId: jest.fn().mockResolvedValue({ roleKey: 'admin' }),
    countByRole: jest.fn().mockResolvedValue(1),
    removeByUserId: jest.fn(),
  };
  const publish = jest.fn();
  const controller = new RevokeUserRoleController(
    roles as unknown as UserRoleRepositoryPort,
    { publish } as unknown as EventBus,
    {} as never,
  );
  const envelope = {
    data: { userId: 'u' },
    correlationId: 'workflow',
    causationId: 'attempt',
  } as ConsumedCommandEnvelope<{ userId: string }>;
  await controller.revoke(envelope);
  expect(roles.removeByUserId).not.toHaveBeenCalled();
  expect(publish.mock.calls[0][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt',
    data: { ok: false, error: { code: 'LAST_ADMIN_PROTECTED' } },
  });
});

it('rejects an expired command before reading or changing the assignment', async () => {
  const roles = { findByUserId: jest.fn(), removeByUserId: jest.fn() };
  const publish = jest.fn();
  const controller = new RevokeUserRoleController(
    roles as unknown as UserRoleRepositoryPort,
    { publish } as unknown as EventBus,
    {} as never,
  );
  await controller.revoke({
    data: { userId: 'u', expiresAt: '2000-01-01T00:00:00.000Z' },
    correlationId: 'workflow',
    causationId: 'attempt',
  } as ConsumedCommandEnvelope<{ userId: string; expiresAt: string }>);
  expect(roles.findByUserId).not.toHaveBeenCalled();
  expect(roles.removeByUserId).not.toHaveBeenCalled();
  expect(publish.mock.calls[0][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt',
    data: { ok: false, error: { code: 'EXPIRED' } },
  });
});

it('records a receipt on first revoke with operationKey', async () => {
  const roles = {
    findByUserId: jest.fn().mockResolvedValue({ roleKey: 'reviewer' }),
    countByRole: jest.fn().mockResolvedValue(1),
    removeByUserId: jest.fn().mockResolvedValue({ roleKey: 'reviewer' }),
  };
  const receipts = {
    find: jest.fn().mockResolvedValue(undefined),
    claim: jest.fn().mockResolvedValue(undefined),
    finish: jest.fn().mockResolvedValue(undefined),
  };
  const publish = jest.fn();
  const controller = new RevokeUserRoleController(
    roles as unknown as UserRoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.revoke({
    data: {
      userId: 'u',
      operationKey: 'revoke-key',
      expiresAt: '2099-01-01T00:00:00.000Z',
    },
    correlationId: 'workflow',
    causationId: 'attempt-1',
  } as ConsumedCommandEnvelope<{
    userId: string;
    operationKey: string;
    expiresAt: string;
  }>);
  expect(receipts.find).toHaveBeenCalledWith(
    'revoke-key',
    'authorization.revoke_user_role',
  );
  expect(receipts.claim).toHaveBeenCalledWith(
    'revoke-key',
    'authorization.revoke_user_role',
  );
  expect(receipts.finish).toHaveBeenCalledWith('revoke-key', {
    ok: true,
    alreadyDone: false,
    previousRoleId: 'reviewer',
  });
  expect(publish.mock.calls.map(([event]) => event.data)).toEqual([
    { userId: 'u' },
    { ok: true, alreadyDone: false, previousRoleId: 'reviewer' },
  ]);
});

it('replays stored revoke receipt after expiry without accessing roles', async () => {
  const roles = { findByUserId: jest.fn(), removeByUserId: jest.fn() };
  const receipts = {
    find: jest.fn().mockResolvedValue({
      ok: true,
      alreadyDone: false,
      previousRoleId: 'reviewer',
    }),
    claim: jest.fn(),
    finish: jest.fn(),
  };
  const publish = jest.fn();
  const controller = new RevokeUserRoleController(
    roles as unknown as UserRoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.revoke({
    data: {
      userId: 'u',
      operationKey: 'revoke-key',
      expiresAt: '2000-01-01T00:00:00.000Z',
    },
    correlationId: 'workflow',
    causationId: 'attempt-2',
  } as ConsumedCommandEnvelope<{
    userId: string;
    operationKey: string;
    expiresAt: string;
  }>);
  expect(roles.findByUserId).not.toHaveBeenCalled();
  expect(roles.removeByUserId).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  expect(receipts.finish).not.toHaveBeenCalled();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish.mock.calls[0][0]).toMatchObject({
    correlationId: 'workflow',
    causationId: 'attempt-2',
    data: { ok: true, alreadyDone: false, previousRoleId: 'reviewer' },
  });
});

it('rejects expired revoke with operationKey and no receipt and records the receipt', async () => {
  const roles = { findByUserId: jest.fn(), removeByUserId: jest.fn() };
  const receipts = {
    find: jest.fn().mockResolvedValue(undefined),
    claim: jest.fn(),
    finish: jest.fn(),
  };
  const publish = jest.fn();
  const controller = new RevokeUserRoleController(
    roles as unknown as UserRoleRepositoryPort,
    { publish } as unknown as EventBus,
    receipts as never,
  );
  await controller.revoke({
    data: {
      userId: 'u',
      operationKey: 'revoke-key',
      expiresAt: '2000-01-01T00:00:00.000Z',
    },
    correlationId: 'workflow',
    causationId: 'attempt-expired',
  } as ConsumedCommandEnvelope<{
    userId: string;
    operationKey: string;
    expiresAt: string;
  }>);
  expect(roles.findByUserId).not.toHaveBeenCalled();
  expect(roles.removeByUserId).not.toHaveBeenCalled();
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
