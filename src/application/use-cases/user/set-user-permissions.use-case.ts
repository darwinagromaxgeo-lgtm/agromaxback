import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { IUserRepository, USER_REPOSITORY } from '../../../domain/repositories/user.repository';
import { CONFIGURABLE_ROLES, normalizeOverrides } from '../../../domain/permissions';
import { SetUserPermissionsDto } from '../../dtos/user/set-user-permissions.dto';

@Injectable()
export class SetUserPermissionsUseCase {
  constructor(@Inject(USER_REPOSITORY) private readonly users: IUserRepository) {}

  async execute(id: string, dto: SetUserPermissionsDto) {
    const user = await this.users.findById(id);
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (!CONFIGURABLE_ROLES.includes(user.role)) {
      throw new BadRequestException('Los permisos de este perfil son fijos. Solo se ajustan los de los vendedores');
    }
    const permissions = normalizeOverrides(user.role, dto.permissions as Record<string, boolean>);
    const canTransferStock = dto.canTransferStock ?? user.canTransferStock === true;
    const updated = await this.users.update(id, { permissions, canTransferStock });
    const { password, ...result } = updated;
    return result;
  }
}
