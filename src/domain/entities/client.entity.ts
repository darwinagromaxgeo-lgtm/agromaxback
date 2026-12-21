export interface ClientEntity {
  id?: string;
  branchId: string;
  name: string;
  documentNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  /** Código de ubigeo del distrito (6 dígitos). */
  ubigeo?: string;
  /** Caserío o centro poblado. */
  hamlet?: string;
  /** Deuda máxima en soles; ausente o 0 = sin límite. */
  creditLimit?: number;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
