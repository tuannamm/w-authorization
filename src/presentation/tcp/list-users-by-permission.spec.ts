import { parseGatewayInput } from '@lib-infrastructure/gateway-rpc/worker';
import type { QueryBus } from '@nestjs/cqrs';
import { PATTERN_METADATA } from '@nestjs/microservices/constants';
import { AccessController } from './access.controller';
import { ListUsersByPermissionInput } from './dto/inputs';
import { ListUsersByPermissionQuery } from '../../application/queries/access.queries';

it('registers the internal RPC and forwards its DTO without requiring an actor', async () => {
  const result = { userIds: ['kc-sub'], nextCursor: null };
  const execute = jest.fn().mockResolvedValue(result);
  const controller = new AccessController({ execute } as unknown as QueryBus);
  expect(
    Reflect.getMetadata(PATTERN_METADATA, controller.listByPermission),
  ).toEqual(['authorization.users.listByPermission']);
  const input = { permission: 'approvals:decide', limit: 1, cursor: 'a' };
  expect(await controller.listByPermission(input)).toEqual(result);
  expect(execute).toHaveBeenCalledWith(new ListUsersByPermissionQuery(input));
});

it('defaults limit to 200 and accepts boundary limits and string cursors', () => {
  expect(
    parseGatewayInput(ListUsersByPermissionInput, {
      permission: 'approvals:decide',
    }),
  ).toEqual({ permission: 'approvals:decide', limit: 200 });
  for (const limit of [1, 500])
    expect(
      parseGatewayInput(ListUsersByPermissionInput, {
        permission: 'x',
        limit,
        cursor: 'kc-sub',
      }),
    ).toEqual({ permission: 'x', limit, cursor: 'kc-sub' });
});
it.each([
  {},
  { permission: '' },
  { permission: '  ' },
  { permission: 5 },
  { permission: 'x', limit: 0 },
  { permission: 'x', limit: 501 },
  { permission: 'x', limit: 1.5 },
  { permission: 'x', limit: null },
  { permission: 'x', limit: '2' },
  { permission: 'x', cursor: 2 },
  { permission: 'x', cursor: null },
])('rejects invalid listByPermission input %#', (input) => {
  expect(() => parseGatewayInput(ListUsersByPermissionInput, input)).toThrow();
});
