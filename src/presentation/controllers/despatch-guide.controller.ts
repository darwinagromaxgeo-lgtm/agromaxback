import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsMongoId, IsOptional } from 'class-validator';
import { BranchScoped } from '../../common/decorators/branch-scoped.decorator';
import { CurrentBranch } from '../../common/decorators/current-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BranchEntity } from '../../domain/entities/branch.entity';
import { DespatchGuideService } from '../../application/services/despatch-guide.service';
import { CreateDespatchGuideDto } from '../../application/dtos/despatch-guide/create-despatch-guide.dto';
import { PaginationDto } from '../../application/dtos/common/pagination.dto';

class GuideIdParams { @IsMongoId() id: string; }
class GuideListQuery extends PaginationDto {
  @IsOptional() @IsMongoId() purchaseId?: string;
}

@ApiTags('Despatch guides')
@ApiBearerAuth('JWT')
@Controller('despatch-guides')
@BranchScoped()
@Roles('ADMIN')
export class DespatchGuideController {
  constructor(private readonly guides: DespatchGuideService) {}

  @Get('status') @ApiOperation({ summary: 'Disponibilidad de guías de remisión en la sucursal' })
  status(@CurrentBranch() branch: BranchEntity) { return this.guides.status(branch); }

  @Get('purchase/:id') @ApiOperation({ summary: 'Datos de una compra para preparar su guía' })
  prepare(@Param() params: GuideIdParams, @CurrentBranch() branch: BranchEntity) { return this.guides.prepare(params.id, branch); }

  @Get() @ApiOperation({ summary: 'Listar guías de remisión' })
  list(@Query() query: GuideListQuery) { return this.guides.list(query.page, query.limit, query.purchaseId); }

  @Get(':id') @ApiOperation({ summary: 'Detalle de una guía con su PDF, XML y constancia' })
  get(@Param() params: GuideIdParams) { return this.guides.get(params.id); }

  @Post() @ApiOperation({ summary: 'Emitir una guía de remisión por compra' })
  create(@Body() dto: CreateDespatchGuideDto, @CurrentBranch() branch: BranchEntity, @CurrentUser('id') userId: string) { return this.guides.create(dto, branch, userId); }

  @Post(':id/check') @ApiOperation({ summary: 'Consultar en SUNAT el resultado de una guía pendiente' })
  check(@Param() params: GuideIdParams) { return this.guides.check(params.id); }
}
