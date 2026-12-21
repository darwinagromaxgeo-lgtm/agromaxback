import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/** Fields derived from the purchase cost. Accounts without the "viewCosts" permission never receive them. */
export const COST_FIELDS = new Set(['minSalePrice', 'minMarginPercent']);

const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

export function stripCostFields(value: unknown, depth = 0): unknown {
  if (depth > 12) return value;
  if (Array.isArray(value)) return value.map((item) => stripCostFields(item, depth + 1));
  if (!isPlain(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!COST_FIELDS.has(key)) result[key] = stripCostFields(item, depth + 1);
  }
  return result;
}

@Injectable()
export class CostVisibilityInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const permissions = context.switchToHttp().getRequest()?.user?.permissions;
    if (!permissions || permissions.viewCosts) return next.handle();
    return next.handle().pipe(map((data) => stripCostFields(data)));
  }
}
