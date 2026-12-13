import {
  maxListPageSize,
  maxListSearchLength,
  sortOrders,
} from "@wfh/contracts";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class PaginationDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4_294_967_295)
  @IsOptional()
  page?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(maxListPageSize)
  @IsOptional()
  pageSize?: number;

  @IsString()
  @Length(1, 32)
  @IsOptional()
  sortBy?: string;

  @IsIn(sortOrders)
  @IsOptional()
  sortOrder?: (typeof sortOrders)[number];
}

export class SearchPageDto extends PaginationDto {
  @IsString()
  @MaxLength(maxListSearchLength)
  @IsOptional()
  search?: string;
}

export function rpcPagination({
  page,
  pageSize,
  sortBy,
  sortOrder,
}: PaginationDto) {
  return {
    page,
    pageSize,
    sortBy,
    sortOrder:
      sortOrder === "asc"
        ? ("SORT_ORDER_ASC" as const)
        : sortOrder === "desc"
          ? ("SORT_ORDER_DESC" as const)
          : undefined,
  };
}
