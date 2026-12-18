import { AccountingRead } from '../../common/decorators/accounting-access.decorator';
import { SellerAccess } from '../../common/decorators/seller-access.decorator';
import { Controller, Get, Post, Put, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiParam } from '@nestjs/swagger';
import { CreateClientUseCase } from '../../application/use-cases/client/create-client.use-case';
import { GetClientsUseCase } from '../../application/use-cases/client/get-clients.use-case';
import { UpdateClientUseCase } from '../../application/use-cases/client/update-client.use-case';
import { CreateClientDto } from '../../application/dtos/client/create-client.dto';
import { UpdateClientDto } from '../../application/dtos/client/update-client.dto';
import { ListClientsDto } from '../../application/dtos/client/list-clients.dto';
import { BranchScoped } from '../../common/decorators/branch-scoped.decorator';
import { CurrentBranch } from '../../common/decorators/current-branch.decorator';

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
  ) {}

  @Post()
  @ApiOperation({ summary: 'Crear cliente', description: 'Registra un nuevo cliente en el sistema' })
  async create(
    @Body() dto: CreateClientDto,
    @CurrentBranch('id') branchId: string,
  ) {
    return this.createClient.execute(dto, branchId);
  }

  @Get()
  @ApiOperation({ summary: 'Listar clientes', description: 'Obtiene lista paginada de clientes' })
  async findAll(@Query() filter: ListClientsDto) { return this.getClients.execute(filter); }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener cliente', description: 'Devuelve un cliente de la sucursal activa, aunque esté inactivo' })
  @ApiParam({ name: 'id', description: 'ID del cliente' })
  async findOne(@Param('id') id: string) { return this.getClients.findById(id); }

  @Put(':id')
  @ApiOperation({ summary: 'Actualizar cliente', description: 'Modifica los datos de un cliente existente' })
  @ApiParam({ name: 'id', description: 'ID del cliente' })
  async update(@Param('id') id: string, @Body() dto: UpdateClientDto) {
    return this.updateClient.execute(id, dto);
  }
}
