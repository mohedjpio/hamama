import { Controller, Get, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Public } from '../common/decorators';
import { DirectoryService } from './directory.service';

export class DirectoryQueryDto {
  /** What the guest typed: a restaurant name, a dish, or both. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  area?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  cuisine?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  pageSize?: number;
}

/** The public directory: no auth, only restaurants that are serving. */
@Public()
@Controller('public/restaurants')
export class DirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  @Get()
  list(@Query() query: DirectoryQueryDto) {
    return this.directory.list(query);
  }
}
