import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CLIENT_REPOSITORY, ClientUsage, IClientRepository } from '../../../domain/repositories/client.repository';
import { ClientEntity } from '../../../domain/entities/client.entity';

const money = (amount: number) => `S/ ${amount.toFixed(2)}`;

export type ClientRemovalCheck = ClientUsage & {
  /** Nothing is owed: it can be deactivated. */
  canDeactivate: boolean;
  /** Nothing is owed and nothing references it: it can be deleted for good. */
  canDelete: boolean;
  /** Why it can't be deleted (debt or history), in Spanish for the UI. */
  reason?: string;
};

/**
 * A client with pending debt can't be deleted or deactivated: the debt would be left without
 * an owner in the POS. A client with sales, quotes or credits can only be deactivated, so the
 * history keeps pointing at it.
 */
@Injectable()
export class ClientRemovalUseCase {
  constructor(@Inject(CLIENT_REPOSITORY) private readonly clients: IClientRepository) {}

  async check(id: string): Promise<ClientRemovalCheck> {
    return this.describe(await this.find(id));
  }

  async remove(id: string) {
    const client = await this.find(id);
    const check = await this.describe(client);
    if (!check.canDelete) throw new ConflictException(check.reason);
    await this.clients.delete(id);
    return { id, deleted: true };
  }

  /** Throws when the client still owes money. Used before deactivating. */
  async assertCanDeactivate(client: ClientEntity) {
    const usage = await this.clients.usage(client.id!);
    if (usage.pendingDebt > 0) {
      throw new ConflictException(`No se puede inactivar a ${client.name}: tiene una deuda pendiente de ${money(usage.pendingDebt)}. Cobra la deuda primero.`);
    }
  }

  private async find(id: string) {
    const client = /^[a-f\d]{24}$/i.test(id) ? await this.clients.findById(id) : null;
    if (!client) throw new NotFoundException('Cliente no encontrado en la sucursal activa');
    return client;
  }

  private async describe(client: ClientEntity): Promise<ClientRemovalCheck> {
    const usage = await this.clients.usage(client.id!);
    const hasDebt = usage.pendingDebt > 0;
    const history = [
      usage.sales && `${usage.sales} ${usage.sales === 1 ? 'venta' : 'ventas'}`,
      usage.quotes && `${usage.quotes} ${usage.quotes === 1 ? 'cotización' : 'cotizaciones'}`,
      usage.credits && `${usage.credits} ${usage.credits === 1 ? 'crédito' : 'créditos'}`,
    ].filter(Boolean) as string[];
    const reason = hasDebt
      ? `No se puede eliminar a ${client.name}: tiene una deuda pendiente de ${money(usage.pendingDebt)}. Cobra la deuda primero.`
      : history.length
        ? `${client.name} tiene ${history.join(', ')} registradas. Para conservar ese historial no se elimina: inactívalo y dejará de aparecer en el POS y en las cotizaciones.`
        : undefined;
    return { ...usage, canDeactivate: !hasDebt, canDelete: !reason, ...(reason ? { reason } : {}) };
  }
}
