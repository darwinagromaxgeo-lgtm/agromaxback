import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { UpdateClientDto } from '../../dtos/client/update-client.dto';
import {
  CLIENT_REPOSITORY,
  IClientRepository,
} from '../../../domain/repositories/client.repository';
import { ClientRemovalUseCase } from './client-removal.use-case';

@Injectable()
export class UpdateClientUseCase {
  constructor(
    @Inject(CLIENT_REPOSITORY)
    private readonly clientRepository: IClientRepository,
    private readonly removal: ClientRemovalUseCase,
  ) {}

  async execute(id: string, dto: UpdateClientDto, role?: string) {
    const client = await this.clientRepository.findById(id);
    if (!client) {
      throw new NotFoundException('Cliente no encontrado en la sucursal activa');
    }

    // The form sends every field: only a real change of the limit needs an admin.
    if (dto.creditLimit !== undefined && (dto.creditLimit || 0) !== (client.creditLimit || 0) && role !== 'ADMIN') {
      throw new ForbiddenException('Solo un administrador puede cambiar el límite de crédito');
    }
    if (dto.isActive === false && client.isActive !== false) await this.removal.assertCanDeactivate(client);

    const documentNumber = dto.documentNumber?.trim() || undefined;
    if (documentNumber && documentNumber !== client.documentNumber) {
      const duplicate = await this.clientRepository.findByDocumentNumber(documentNumber);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException('El número de documento ya está registrado en esta sucursal');
      }
    }

    return this.clientRepository.update(id, {
      ...dto,
      ...(dto.documentNumber !== undefined ? { documentNumber } : {}),
    });
  }
}
