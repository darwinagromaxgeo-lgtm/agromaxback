export interface PriceTierEntity {
  id?: string;
  name: string;
  description?: string;
  priority: number;
  isActive: boolean;
  purchaseMarkupPercent?: number;
  createdAt?: Date;
}
