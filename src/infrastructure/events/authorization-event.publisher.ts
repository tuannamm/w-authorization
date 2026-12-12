import { Injectable } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';
import type { AuthorizationEvents } from '../../application/commands/transactional-role.handlers';
import { RolesChangedEvent, UserRolesChangedEvent } from './authorization.events';

@Injectable()
export class AuthorizationEventPublisher implements AuthorizationEvents {
  constructor(private readonly events: EventBus) {}
  roleChanged(roleKey: string, change: 'created' | 'updated' | 'deleted') {
    this.events.publish(new RolesChangedEvent({ roleKey, change }));
  }
  userRolesChanged(userId: string) {
    this.events.publish(new UserRolesChangedEvent({ userId }));
  }
}
