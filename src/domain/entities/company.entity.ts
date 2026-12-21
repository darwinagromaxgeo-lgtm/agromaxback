export interface CompanyBankAccount {
  type?: 'BANK' | 'YAPE' | 'PLIN';
  bank: string;
  currency: 'PEN' | 'USD';
  accountNumber: string;
  cci?: string;
  holder: string;
  isActive: boolean;
}

export interface CompanyEntity {
  id?: string;
  name: string;
  ruc: string;
  address?: string;
  phone?: string;
  bankAccounts?: CompanyBankAccount[];
  bankAccountsRevision?: number;
  /** Present when the company has its own logo; used as cache version. */
  logoUpdatedAt?: Date;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
