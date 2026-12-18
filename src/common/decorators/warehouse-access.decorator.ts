import { SetMetadata } from '@nestjs/common';

export const WAREHOUSE_DENIED_KEY = 'warehouseDenied';
/** Blocks every request from the ALMACENERO profile: it manages inventory, not sales, cash or finances. */
export const WarehouseDenied = () => SetMetadata(WAREHOUSE_DENIED_KEY, true);
