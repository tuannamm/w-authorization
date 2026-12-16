import { Controller, Inject } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { USER_ROLE_REPOSITORY } from '../../bootstrap/tokens';
import type { UserRoleRepositoryPort } from '../../application/ports/user-role-repository.port';
import { assertCanRevokeUserRole } from '../../application/commands/revoke-user-role';
import { DomainError } from '../../domain/errors/domain-error';
import { CanRevokeRoleInput } from './dto/inputs';

@Controller()
export class CanRevokeRoleController {
  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly roles: UserRoleRepositoryPort,
  ) {}

  @MessagePattern('authorization.users.canRevokeRole')
  async canRevoke(
    @Payload() input: CanRevokeRoleInput,
  ): Promise<{ ok: boolean; reason?: string }> {
    try {
      await assertCanRevokeUserRole(this.roles, input.userId);
      return { ok: true };
    } catch (error) {
      if (error instanceof DomainError && error.code === 'LAST_ADMIN_PROTECTED')
        return { ok: false, reason: error.code };
      throw error;
    }
  }
}
