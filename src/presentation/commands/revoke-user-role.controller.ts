import { Controller, Inject } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';
import { Payload } from '@nestjs/microservices';
import { RequestContext } from '@lib-infrastructure/core';
import {
  ConsumedCommand,
  type ConsumedCommandEnvelope,
} from '@lib-infrastructure/events';
import { IsISO8601, IsString, Matches, ValidateIf } from 'class-validator';
import { USER_ROLE_REPOSITORY } from '../../bootstrap/tokens';
import type { UserRoleRepositoryPort } from '../../application/ports/user-role-repository.port';
import { revokeUserRole } from '../../application/commands/revoke-user-role';
import { UserRolesChangedEvent } from '../../infrastructure/events/authorization.events';
import { RevokeUserRoleResultEvent } from '../../infrastructure/events/revoke-user-role-result.event';
import { OperationReceipts } from '../../infrastructure/operation-receipts';
import { DomainError } from '../../domain/errors/domain-error';

class RevokeUserRoleData {
  @IsString() @Matches(/\S/) userId!: string;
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
export class RevokeUserRoleController {
  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly roles: UserRoleRepositoryPort,
    private readonly events: EventBus,
    private readonly receipts: OperationReceipts,
  ) {}
  @ConsumedCommand({
    pattern: 'authorization.revoke_user_role',
    version: 1,
    data: RevokeUserRoleData,
  })
  async revoke(
    @Payload() envelope: ConsumedCommandEnvelope<RevokeUserRoleData>,
  ): Promise<void> {
    const { userId, operationKey, expiresAt } = envelope.data;
    const command = 'authorization.revoke_user_role';
    const publish = (data: any) =>
      RequestContext.run(
        {
          ...RequestContext.current(),
          requestId: envelope.correlationId,
          causationId: envelope.causationId,
        },
        () => this.events.publish(new RevokeUserRoleResultEvent(data)),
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
    try {
      const previous = await revokeUserRole(this.roles, userId);
      if (previous) this.events.publish(new UserRolesChangedEvent({ userId }));
      data = {
        ok: true,
        alreadyDone: !previous,
        ...(previous ? { previousRoleId: previous.roleKey } : {}),
      };
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      data = { ok: false, error: { code: error.code, message: error.message } };
    }
    if (operationKey) await this.receipts.finish(operationKey, data);
    publish(data);
  }
}
