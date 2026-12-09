import type { Actor } from '../security/actor';

export class GetUserAccessQuery {
  constructor(
    readonly input: { userId: string },
    readonly actor?: Actor,
  ) {}
}
export class GetMyAccessQuery {
  constructor(readonly actor?: Actor) {}
}
/** Internal: the gateway asks what a user may do. No actor, no HTTP route. */
export class ResolveAccessQuery {
  constructor(readonly userId: string) {}
}

export interface ListUsersByPermissionInput {
  permission: string;
  limit?: number;
  cursor?: string;
}
export interface ListUsersByPermissionResult {
  userIds: string[];
  nextCursor: string | null;
  includesUnassignedDefaultMembers?: true;
}
/** Internal service RPC; no actor or gateway route. */
export class ListUsersByPermissionQuery {
  constructor(readonly input: ListUsersByPermissionInput) {}
}
