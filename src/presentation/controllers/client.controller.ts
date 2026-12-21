import { AccountingRead } from '../../common/decorators/accounting-access.decorator';
import { SellerAccess } from '../../common/decorators/seller-access.decorator';
import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiParam } from '@nestjs/swagger';
import { CreateClientUseCase } from '../../application/use-cases/client/create-client.use-case';
import { GetClientsUseCase } from '../../application/use-cases/client/get-clients.use-case';
import { UpdateClientUseCase } from '../../application/use-cases/client/update-client.use-case';
import { ClientRemovalUseCase } from '../../application/use-cases/client/client-removal.use-case';
import { Roles } from '../../common/decorators/roles.decorator';
import { CreateClientDto } from '../../application/dtos/client/create-client.dto';
import { UpdateClientDto } from '../../application/dtos/client/update-client.dto';
import { ListClientsDto } from '../../application/dtos/client/list-clients.dto';
import { BranchScoped } from '../../common/decorators/branch-scoped.decorator';
import { CurrentBranch } from '../../common/decorators/current-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Clients')
@ApiBearerAuth('JWT')
@AccountingRead()
@Controller('clients')
@BranchScoped()
@SellerAccess()
export class ClientController {
  constructor(
    private readonly createClient: CreateClientUseCase,
    private readonly getClients: GetClientsUseCase,
    private readonly updateClient: UpdateClientUseCase,
    private readonly removal: ClientRemovalUseCase,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Crear cliente', description: 'Registra un nuevo cliente en el sistema' })
  async create(
    @Body() dto: CreateClientDto,
    @CurrentBranch('id') branchId: string,
    @CurrentUser('role') role: string,
  ) {
    return this.createClient.execute(dto, branchId, role);
  }

  @Get()
  @ApiOperation({ summary: 'Listar clientes', description: 'Obtiene lista paginada de clientes' })
  async findAll(@Query() filter: ListClientsDto) { return this.getClients.execute(filter); }

  @Get(':id/removal-check')
  @ApiOperation({ summary: 'Revisar si un cliente se puede inactivar o eliminar', description: 'Deuda pendiente e historial (ventas, cotizaciones, créditos) del cliente en la sucursal activa' })
  @ApiParam({ name: 'id', description: 'ID del cliente' })
  async removalCheck(@Param('id') id: string) { return this.removal.check(id); }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener cliente', description: 'Devuelve un cliente de la sucursal activa, aunque esté inactivo' })
  @ApiParam({ name: 'id', description: 'ID del cliente' })
  async findOne(@Param('id') id: string) { return this.getClients.findById(id); }

  @Put(':id')
  @ApiOperation({ summary: 'Actualizar cliente', description: 'Modifica los datos de un cliente existente' })
  @ApiParam({ name: 'id', description: 'ID del cliente' })
  async update(@Param('id') id: string, @Body() dto: UpdateClientDto, @CurrentUser('role') role: string) {
    return this.updateClient.execute(id, dto, role);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Eliminar cliente', description: 'Solo si no tiene deuda pendiente ni ventas, cotizaciones o créditos registrados; si no, se debe inactivar' })
  @ApiParam({ name: 'id', description: 'ID del cliente' })
  async remove(@Param('id') id: string) { return this.removal.remove(id); }
}
