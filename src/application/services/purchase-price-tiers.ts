import { ConflictException } from '@nestjs/common';
import { PriceTierEntity } from '../../domain/entities/price-range.entity';

export function checkPurchasePriceTiers(tiers: PriceTierEntity[], submittedIds?: string[]) {
  if (!submittedIds) return;
  const currentIds = tiers.slice(0, 3).map(tier => tier.id);
  if (submittedIds.length !== currentIds.length || submittedIds.some((id, index) => id !== currentIds[index])) {
    throw new ConflictException('Los rangos de precio cambiaron. Vuelve a abrir la compra para usar la configuración actual.');
  }
}
