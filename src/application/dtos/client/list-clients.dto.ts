import { IsIn, IsOptional } from 'class-validator';
import { PaginationDto } from '../common/pagination.dto';

export class ListClientsDto extends PaginationDto {
  /** 'true' lists inactive clients too (Clientes page, to reactivate them). Others only see active ones. */
  @IsOptional()
  @IsIn(['true', 'false'])
  includeInactive?: 'true' | 'false';
}
