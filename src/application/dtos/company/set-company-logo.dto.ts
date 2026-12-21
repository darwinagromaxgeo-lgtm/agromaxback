import { IsString, Matches, MaxLength } from 'class-validator';

/** Logos are resized in the browser; 400 KB keeps documents and requests light. */
export const COMPANY_LOGO_MAX_LENGTH = 400_000;

export class SetCompanyLogoDto {
  @IsString()
  @MaxLength(COMPANY_LOGO_MAX_LENGTH, { message: 'El logo es demasiado pesado. Usa una imagen más pequeña' })
  @Matches(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/, { message: 'El logo debe ser una imagen PNG o JPG' })
  logo: string;
}
