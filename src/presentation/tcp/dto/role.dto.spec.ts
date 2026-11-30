import { parseGatewayInput } from '@lib-infrastructure/gateway-rpc/worker';
import {
  AddRolePermissionsInput,
  AssignUserRoleInput,
  CreateRoleInput,
  GetPermissionInput,
  GetRoleInput,
  GetUserRoleInput,
  ListRoleUsersInput,
  UpdateRoleInput,
} from './inputs';

describe('flat authorization inputs', () => {
  it('accepts metadata and strips undefined optional fields', () => {
    expect(
      parseGatewayInput(UpdateRoleInput, {
        key: 'qa',
        name: 'N',
        description: undefined,
        requestId: 'r',
        user: { sub: 'u', iss: 'i' },
      }),
    ).toEqual({ key: 'qa', name: 'N' });
    expect(
      parseGatewayInput(UpdateRoleInput, { key: 'qa', description: '' }),
    ).toEqual({ key: 'qa', description: '' });
    expect(
      parseGatewayInput(CreateRoleInput, {
        key: 'qa',
        name: 'QA',
        permissionKeys: ['a:b'],
      }),
    ).toEqual({ key: 'qa', name: 'QA', permissionKeys: ['a:b'] });
  });
  it('applies pagination defaults and transforms query values', () => {
    expect(parseGatewayInput(ListRoleUsersInput, { key: 'qa' })).toEqual({
      key: 'qa',
      page: 1,
      limit: 10,
    });
    expect(
      parseGatewayInput(ListRoleUsersInput, {
        key: 'qa',
        page: '3',
        limit: '50',
      }),
    ).toEqual({ key: 'qa', page: 3, limit: 50 });
  });
  it.each([
    [CreateRoleInput, { key: 'qa' }],
    [CreateRoleInput, { key: 'qa', name: 'QA', kind: 'system' }],
    [CreateRoleInput, { key: 'qa', name: 'QA', permissionKeys: [1] }],
    [CreateRoleInput, { key: 'qa', name: '  ' }],
    [CreateRoleInput, { key: 'qa', name: 'QA', description: '' }],
    [UpdateRoleInput, { key: 'qa' }],
    [UpdateRoleInput, { key: 'qa', name: null }],
    [UpdateRoleInput, { key: 'qa', description: 'x'.repeat(256) }],
    [AddRolePermissionsInput, { key: 'qa', permissionKeys: [] }],
    [AssignUserRoleInput, { id: 'u', roleKey: ['a'] }],
    [GetRoleInput, {}],
    [GetPermissionInput, { key: '' }],
    [GetUserRoleInput, { id: ' ' }],
    [ListRoleUsersInput, { key: 'qa', page: '0' }],
    [ListRoleUsersInput, { key: 'qa', limit: '101' }],
    [ListRoleUsersInput, { key: 'qa', page: ['1', '2'] }],
    [
      CreateRoleInput,
      JSON.parse('{"key":"qa","name":"QA","__proto__":{"x":1}}'),
    ],
  ])('rejects malformed flat input %#', (dto, data) => {
    expect(() => parseGatewayInput(dto as never, data)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
  it('returns sorted unique field paths and the special empty patch message', () => {
    expect.assertions(2);
    try {
      parseGatewayInput(UpdateRoleInput, {
        key: 'qa',
        name: null,
        description: null,
        extra: true,
      });
    } catch (error) {
      expect(error).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'Invalid input fields',
        details: { fields: ['description', 'extra', 'name'] },
      });
    }
    expect(() =>
      parseGatewayInput(UpdateRoleInput, { key: 'qa', name: undefined }),
    ).toThrow('At least one field is required');
  });
});
