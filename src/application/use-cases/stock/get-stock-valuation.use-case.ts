import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { BranchEntity } from '../../../domain/entities/branch.entity';
import { IStockRepository, STOCK_REPOSITORY } from '../../../domain/repositories/stock.repository';

@Injectable()
export class GetStockValuationUseCase {
  constructor(@Inject(STOCK_REPOSITORY) private readonly stockRepository: IStockRepository) {}

  async execute(companyId: string, branch: BranchEntity) {
    if (!branch.id || !branch.companyIds.includes(companyId)) {
      throw new ForbiddenException('La empresa no está asignada a esta sucursal');
    }
    return this.stockRepository.findValuation(companyId, branch.id);
  }
}
