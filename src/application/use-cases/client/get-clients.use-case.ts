import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { IClientRepository, CLIENT_REPOSITORY } from '../../../domain/repositories/client.repository';
import { ListClientsDto } from '../../dtos/client/list-clients.dto';

@Injectable()
export class GetClientsUseCase {
  constructor(@Inject(CLIENT_REPOSITORY) private readonly clientRepository: IClientRepository) {}
  async execute(filter: ListClientsDto) {
    const isActive = filter.includeInactive === 'true' ? undefined : true;
    return this.clientRepository.findAll({ search: filter.search, isActive }, filter.page, filter.limit);
  }

  async findById(id: string) {
    if (!/^[a-f\d]{24}$/i.test(id)) throw new NotFoundException('Cliente no encontrado');
    const client = await this.clientRepository.findById(id);
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return client;
  }
}
