import { BaseEvent, IntegrationEvent } from '@lib-infrastructure/events';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
class RestoreRoleError {
  @IsString() code!: string;
  @IsString() message!: string;
}
export class RestoreUserRoleResultData {
  @IsBoolean() ok!: boolean;
  @IsOptional() @IsBoolean() alreadyDone?: boolean;
  @IsOptional() @IsString() skipped?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => RestoreRoleError)
  error?: RestoreRoleError;
}
@IntegrationEvent({
  type: 'authorization',
  action: 'restore_user_role_result',
  version: 1,
  data: RestoreUserRoleResultData,
})
export class RestoreUserRoleResultEvent extends BaseEvent<RestoreUserRoleResultData> {}
