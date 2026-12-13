import type { Pagination__Output } from "@wfh/contracts/generated/common/v1/Pagination";

export function listPage(
  pagination: Pagination__Output | null | undefined,
  sizes: { defaultPageSize: number; maxPageSize: number },
  columns: Readonly<Record<string, string>>,
  defaultColumn: string,
) {
  const page = pagination?.page ?? 1;
  const pageSize = pagination?.pageSize ?? sizes.defaultPageSize;
  const offset = (page - 1) * pageSize;
  const sortBy = pagination?.sortBy ?? defaultColumn;
  const direction = pagination?.sortOrder;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > sizes.maxPageSize ||
    !Number.isSafeInteger(offset) ||
    !Object.hasOwn(columns, sortBy) ||
    (direction !== undefined &&
      direction !== "SORT_ORDER_UNSPECIFIED" &&
      direction !== "SORT_ORDER_ASC" &&
      direction !== "SORT_ORDER_DESC")
  ) {
    return undefined;
  }
  return {
    page,
    pageSize,
    offset,
    orderBy: `${columns[sortBy]} ${direction === "SORT_ORDER_ASC" ? "ASC" : "DESC"}`,
  };
}
