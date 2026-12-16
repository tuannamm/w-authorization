import { Controller, Inject } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';
import { Payload } from '@nestjs/microservices';
import { RequestContext } from '@lib-infrastructure/core';
import {
  ConsumedCommand,
  type ConsumedCommandEnvelope,
} from '@lib-infrastructure/events';
import { IsISO8601, IsString, Matches, ValidateIf } from 'class-validator';
import { ROLE_REPOSITORY, USER_ROLE_REPOSITORY } from '../../bootstrap/tokens';
import type { RoleRepositoryPort } from '../../application/ports/role-repository.port';
import type { UserRoleRepositoryPort } from '../../application/ports/user-role-repository.port';
import { OperationReceipts } from '../../infrastructure/operation-receipts';
import { UserRolesChangedEvent } from '../../infrastructure/events/authorization.events';
import { RestoreUserRoleResultEvent } from '../../infrastructure/events/restore-user-role-result.event';
class RestoreRoleData {
  @IsString() @Matches(/\S/) userId!: string;
  @IsString() @Matches(/\S/) roleId!: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  operationKey?: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}T/)
  expiresAt?: string;
}
@Controller()
export class RestoreUserRoleController {
  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly users: UserRoleRepositoryPort,
    @Inject(ROLE_REPOSITORY) private readonly roles: RoleRepositoryPort,
    private readonly events: EventBus,
    private readonly receipts: OperationReceipts,
  ) {}
  @ConsumedCommand({
    pattern: 'authorization.restore_user_role',
    version: 1,
    data: RestoreRoleData,
  })
  async restore(
    @Payload() envelope: ConsumedCommandEnvelope<RestoreRoleData>,
  ): Promise<void> {
    const { userId, roleId, operationKey, expiresAt } = envelope.data;
    const command = 'authorization.restore_user_role';
    const publish = (data: any) =>
      RequestContext.run(
        {
          ...RequestContext.current(),
          requestId: envelope.correlationId,
          causationId: envelope.causationId,
        },
        () => this.events.publish(new RestoreUserRoleResultEvent(data)),
      );
    const stored = operationKey
      ? await this.receipts.find(operationKey, command)
      : undefined;
    if (stored) {
      publish(stored);
      return;
    }
    if (expiresAt && Date.now() > Date.parse(expiresAt)) {
      const data = { ok: false, error: { code: 'EXPIRED', message: 'Command expired' } };
      if (operationKey) {
        await this.receipts.claim(operationKey, command);
        await this.receipts.finish(operationKey, data);
      }
      publish(data);
      return;
    }
    if (operationKey) await this.receipts.claim(operationKey, command);
    let data: object;
    if (await this.users.findByUserId(userId))
      data = { ok: true, skipped: 'ROLE_ALREADY_ASSIGNED' };
    else if (!(await this.roles.findByKey(roleId)))
      data = { ok: true, skipped: 'ROLE_NOT_FOUND' };
    else if (
      await this.users.assignIfMissing(userId, roleId, envelope.actor.id)
    ) {
      this.events.publish(new UserRolesChangedEvent({ userId }));
      data = { ok: true, alreadyDone: false };
    } else data = { ok: true, skipped: 'ROLE_ALREADY_ASSIGNED' };
    if (operationKey) await this.receipts.finish(operationKey, data);
    publish(data);
  }
}
