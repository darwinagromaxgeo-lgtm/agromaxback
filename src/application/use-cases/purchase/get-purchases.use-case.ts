import { Injectable, Inject } from '@nestjs/common';
import { IPurchaseRepository, PURCHASE_REPOSITORY } from '../../../domain/repositories/purchase.repository';
import { FilterPurchaseDto } from '../../dtos/purchase/filter-purchase.dto';

@Injectable()
export class GetPurchasesUseCase {
  constructor(@Inject(PURCHASE_REPOSITORY) private readonly purchaseRepository: IPurchaseRepository) {}

  async execute(filter: FilterPurchaseDto) {
    return this.purchaseRepository.findAll({
      companyId: filter.companyId,
      startDate: filter.startDate ? new Date(filter.startDate + 'T00:00:00.000-05:00') : undefined,
      endDate: filter.endDate ? new Date(filter.endDate + 'T23:59:59.999-05:00') : undefined,
      // issueDate se guarda como fecha sin hora (medianoche UTC): se compara con límites UTC del mismo día.
      issueStartDate: filter.startDate ? new Date(filter.startDate + 'T00:00:00.000Z') : undefined,
      issueEndDate: filter.endDate ? new Date(filter.endDate + 'T23:59:59.999Z') : undefined,
    }, filter.page, filter.limit);
  }
}
