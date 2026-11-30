import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import { parseGatewayInput } from '@lib-infrastructure/gateway-rpc/worker';
import { AssignUserRoleCommand } from '../../application/commands/role.commands';
import {
  GetMyAccessQuery,
  ResolveAccessQuery,
} from '../../application/queries/access.queries';
import { ListRoleUsersQuery } from '../../application/queries/role.queries';
import { AccessController } from './access.controller';
import {
  AssignUserRoleInput,
  ListRoleUsersInput,
  ResolveAccessInput,
} from './dto/inputs';
import { RoleController } from './role.controller';
import { UserRoleController } from './user-role.controller';
const actor = { userId: 'admin-1', issuer: 'issuer' };
const bus = () => ({ execute: jest.fn().mockResolvedValue('ok') });
describe('TCP controllers', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'log').mockImplementation());
  it('resolves flat id without an actor', async () => {
    const queries = bus();
    await new AccessController(queries as unknown as QueryBus).resolve(
      parseGatewayInput(ResolveAccessInput, { id: 'u1', requestId: 'r' }),
    );
    expect(queries.execute).toHaveBeenCalledWith(new ResolveAccessQuery('u1'));
    expect(() =>
      parseGatewayInput(ResolveAccessInput, { params: { id: 'u1' } }),
    ).toThrow();
  });
  it('passes the actor to my access', async () => {
    const queries = bus();
    await new AccessController(queries as unknown as QueryBus).myAccess(
      actor,
      'r',
    );
    expect(queries.execute).toHaveBeenCalledWith(new GetMyAccessQuery(actor));
  });
  it('passes pagination and path to list users', async () => {
    const queries = bus();
    await new RoleController(
      bus() as unknown as CommandBus,
      queries as unknown as QueryBus,
    ).listUsers(
      parseGatewayInput(ListRoleUsersInput, {
        key: 'qa',
        page: '2',
        limit: '5',
      }),
      actor,
      'r',
    );
    expect(queries.execute).toHaveBeenCalledWith(
      new ListRoleUsersQuery({ key: 'qa', page: 2, limit: 5 }, actor),
    );
  });
  it('passes flat id and role to assignment', async () => {
    const commands = bus();
    await new UserRoleController(
      commands as unknown as CommandBus,
      bus() as unknown as QueryBus,
    ).assignRole(
      parseGatewayInput(AssignUserRoleInput, { id: 'u9', roleKey: 'qa' }),
      actor,
      'r',
    );
    expect(commands.execute).toHaveBeenCalledWith(
      new AssignUserRoleCommand({ userId: 'u9', roleKey: 'qa' }, actor),
    );
    expect(() =>
      parseGatewayInput(AssignUserRoleInput, {
        id: 'u9',
        roleKey: 'qa',
        userId: 'x',
      }),
    ).toThrow();
  });
});
