import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { COMPANY_REPOSITORY, ICompanyRepository } from '../../../domain/repositories/company.repository';

@Injectable()
export class CompanyLogoUseCase {
  constructor(@Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository) {}

  async set(id: string, logo: string | null) {
    const company = await this.companies.setLogo(id, logo);
    if (!company) throw new NotFoundException('Empresa no encontrada');
    return company;
  }

  /** Decodes the stored data URL so it can be served as a normal image. */
  async image(id: string): Promise<{ type: string; data: Buffer }> {
    const logo = await this.companies.findLogo({ id });
    const match = logo?.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/);
    if (!match) throw new NotFoundException('La empresa no tiene logo');
    return { type: match[1], data: Buffer.from(match[2], 'base64') };
  }
}
