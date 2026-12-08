import { validateSync } from 'class-validator';
import type { QueryBus } from '@nestjs/cqrs';
import { AccessController } from './access.controller';
import { HasPermissionInput } from './dto/inputs';

it('returns only whether resolved permissions contain the requested permission', async () => {
  const execute = jest.fn().mockResolvedValue({ permissions: ['approvals:decide'] });
  const controller = new AccessController({ execute } as unknown as QueryBus);
  await expect(controller.hasPermission({ userId: 'u', permission: 'approvals:decide' })).resolves.toEqual({ allowed: true });
  await expect(controller.hasPermission({ userId: 'u', permission: 'approvals:read-all' })).resolves.toEqual({ allowed: false });
  expect(execute.mock.calls[0][0]).toMatchObject({ userId: 'u' });
});

it('validates both RPC input fields', () => {
  for (const input of [{ userId: '', permission: 'approvals:decide' }, { userId: 'u', permission: '' }, { userId: 5, permission: 'x' }, {}]) {
    expect(validateSync(Object.assign(new HasPermissionInput(), input)).length).toBeGreaterThan(0);
  }
});
