import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  Min,
  Max,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  IsNonBlank,
  OptionalField,
  PageQuery,
  RequireAtLeastOne,
} from '@lib-infrastructure/gateway-rpc/worker';

export class GetRoleInput {
  @IsString() @IsNonBlank() @MaxLength(50) declare key: string;
}
export class GetPermissionInput {
  @IsString() @IsNonBlank() @MaxLength(100) declare key: string;
}
export class GetUserRoleInput {
  @IsString() @IsNonBlank() @MaxLength(128) declare id: string;
}
export class GetUserAccessInput extends GetUserRoleInput {}
export class ResolveAccessInput extends GetUserRoleInput {}
export class HasPermissionInput {
  @IsString() @IsNonBlank() @MaxLength(128) declare userId: string;
  @IsString() @IsNonBlank() @MaxLength(100) declare permission: string;
}
export class CanRevokeRoleInput {
  @IsString() @IsNonBlank() @MaxLength(128) declare userId: string;
}
export class AssignUserRoleInput extends GetUserRoleInput {
  @IsString() @IsNonBlank() @MaxLength(50) declare roleKey: string;
}
export class ListRoleUsersInput extends PageQuery({
  defaultLimit: 10,
  maxLimit: 100,
}) {
  @IsString() @IsNonBlank() @MaxLength(50) declare key: string;
}
export class CreateRoleInput extends GetRoleInput {
  @IsString() @IsNonBlank() @MaxLength(100) declare name: string;
  @OptionalField()
  @IsString()
  @IsNonBlank()
  @MaxLength(255)
  declare description?: string;
  @OptionalField()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  declare permissionKeys?: string[];
}
@RequireAtLeastOne('name', 'description')
export class UpdateRoleInput extends GetRoleInput {
  @OptionalField()
  @IsString()
  @IsNonBlank()
  @MaxLength(100)
  declare name?: string;
  @OptionalField() @IsString() @MaxLength(255) declare description?: string;
}
export class DeleteRoleInput extends GetRoleInput {}
export class AddRolePermissionsInput extends GetRoleInput {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  declare permissionKeys: string[];
}
export class RemoveRolePermissionsInput extends AddRolePermissionsInput {}

export class ListUsersByPermissionInput {
  @IsString() @IsNonBlank() declare permission: string;
  @IsInt() @Min(1) @Max(500) limit = 200;
  @OptionalField() @IsString() declare cursor?: string;
}
