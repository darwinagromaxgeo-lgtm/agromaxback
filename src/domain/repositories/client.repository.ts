import { ClientEntity } from '../entities/client.entity';

/** What a client is tied to in the active branch: decides whether it can be deleted or deactivated. */
export interface ClientUsage {
  /** Amount still owed on open credit accounts (PENDING / PARTIAL). */
  pendingDebt: number;
  openCredits: number;
  credits: number;
  sales: number;
  quotes: number;
}

export interface IClientRepository {
  create(client: ClientEntity): Promise<ClientEntity>;
  findAll(filter?: { search?: string; isActive?: boolean }, page?: number, limit?: number): Promise<{ data: ClientEntity[]; total: number }>;
  findById(id: string): Promise<ClientEntity | null>;
  update(id: string, client: Partial<ClientEntity>): Promise<ClientEntity | null>;
  findByDocumentNumber(documentNumber: string): Promise<ClientEntity | null>;
  usage(id: string): Promise<ClientUsage>;
  delete(id: string): Promise<boolean>;
}

export const CLIENT_REPOSITORY = 'CLIENT_REPOSITORY';
