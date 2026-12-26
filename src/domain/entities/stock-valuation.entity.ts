export interface StockValuationRow {
  productId: string;
  name: string;
  categoryId?: string;
  unit?: string;
  isActive?: boolean;
  quantity: number;
  purchase?: {
    id: string;
    unitCost: number;
    date: Date;
    documentType?: string;
    documentSeries?: string;
    documentNumber?: string;
  };
}
