import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { COMPANY_REPOSITORY, ICompanyRepository } from '../../../domain/repositories/company.repository';
import { UpdateCompanyBankAccountsDto } from '../../dtos/company/update-bank-accounts.dto';

@Injectable()
export class UpdateCompanyBankAccountsUseCase {
  constructor(@Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository) {}

  async execute(id: string, dto: UpdateCompanyBankAccountsDto) {
    if (!await this.companies.findById(id)) throw new NotFoundException('Empresa no encontrada');
    const accounts = dto.accounts.map(account => {
      if (account.type !== 'YAPE' && account.type !== 'PLIN') return account;
      if (!/^9\d{8}$/.test(account.accountNumber)) throw new BadRequestException('El celular de Yape o Plin debe tener 9 dígitos y comenzar con 9');
      if (account.currency !== 'PEN') throw new BadRequestException('Las cuentas Yape y Plin deben estar en soles (PEN)');
      if (account.cci) throw new BadRequestException('Las cuentas Yape y Plin no utilizan CCI');
      return { ...account, bank: account.type === 'YAPE' ? 'Yape' : 'Plin' };
    });
    const company = await this.companies.updateBankAccounts(id, accounts, dto.expectedRevision);
    if (!company) throw new ConflictException('Otro administrador actualizó las cuentas. Vuelve a cargar la empresa antes de guardar');
    return company;
  }
}
