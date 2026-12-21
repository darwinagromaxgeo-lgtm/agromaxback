import { IsString, Matches } from 'class-validator';

export class SetBrandColorDto {
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'El color debe tener el formato #RRGGBB' })
  brandColor: string;
}
