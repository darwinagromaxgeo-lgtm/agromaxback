import { Injectable, Inject, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { IUserRepository, USER_REPOSITORY } from '../../../domain/repositories/user.repository';
import { UpdateUserDto } from '../../dtos/user/update-user.dto';
import { normalizeOverrides } from '../../../domain/permissions';

@Injectable()
export class UpdateUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: IUserRepository,
  ) {}

  async execute(id: string, dto: UpdateUserDto, requestingUserId?: string) {
    const user = await this.userRepository.findById(id);
    if (!user) throw new NotFoundException('Usuario no encontrado');

    if (dto.username && dto.username !== user.username) {
      const existing = await this.userRepository.findByUsername(dto.username);
      if (existing) throw new ConflictException('El nombre de usuario ya esta registrado');
    }

    if (dto.email && dto.email !== user.email) {
      const existing = await this.userRepository.findByEmail(dto.email);
      if (existing) throw new ConflictException('El email ya esta registrado');
    }

    const role = dto.role || user.role;
    if (user.role === 'ADMIN' && role !== 'ADMIN') {
      if (requestingUserId && requestingUserId === id) throw new BadRequestException('No puede quitarse a sí mismo el rol de administrador');
      const { total } = await this.userRepository.findAll({ role: 'ADMIN', isActive: true }, 1, 1);
      if (user.isActive && total <= 1) throw new BadRequestException('Debe existir al menos un administrador activo');
    }
    const branchAssignments = role === 'ADMIN' ? [] : (dto.branchAssignments ?? user.branchAssignments ?? []);
    if (role !== 'ADMIN' && !branchAssignments.length) throw new BadRequestException('Asigna al menos una sucursal al usuario');
    const canTransferStock = role === 'VENDEDOR' && (dto.canTransferStock ?? user.canTransferStock) === true;
    // Overrides that no longer make sense for the new role are dropped.
    const permissions = normalizeOverrides(role, user.permissions);
    const updated = await this.userRepository.update(id, { ...dto, branchAssignments, canTransferStock, permissions });
    const { password, ...result } = updated;
    return result;
  }
}
