import { IsBoolean, IsObject, ValidateIf, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';

const rawBoolean = () => Transform(({ obj, key }) => obj[key]);

export class UserPermissionOverridesDto {
  @rawBoolean() @ValidateIf((_, v) => v !== undefined) @IsBoolean() cancelSales?: boolean;
  @rawBoolean() @ValidateIf((_, v) => v !== undefined) @IsBoolean() changePrices?: boolean;
  @rawBoolean() @ValidateIf((_, v) => v !== undefined) @IsBoolean() sellOnCredit?: boolean;
  @rawBoolean() @ValidateIf((_, v) => v !== undefined) @IsBoolean() viewCosts?: boolean;
}

export class SetUserPermissionsDto {
  /** Desired value of each permission. Values equal to the role default are not stored. Empty = role defaults. */
  @IsObject()
  @ValidateNested()
  @Type(() => UserPermissionOverridesDto)
  permissions: UserPermissionOverridesDto;

  @rawBoolean()
  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  canTransferStock?: boolean;
}
