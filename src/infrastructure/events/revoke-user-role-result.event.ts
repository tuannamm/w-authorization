import { BaseEvent, IntegrationEvent } from '@lib-infrastructure/events';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

class RevokeUserRoleError {
  @IsString() code!: string;
  @IsString() message!: string;
}

export class RevokeUserRoleResultData {
  @IsBoolean() ok!: boolean;
  @IsOptional() @IsBoolean() alreadyDone?: boolean;
  @IsOptional() @IsString() previousRoleId?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => RevokeUserRoleError)
  error?: RevokeUserRoleError;
}
@IntegrationEvent({
  type: 'authorization',
  action: 'revoke_user_role_result',
  version: 1,
  data: RevokeUserRoleResultData,
})
export class RevokeUserRoleResultEvent extends BaseEvent<RevokeUserRoleResultData> {}
