import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '../../domain/permissions';

export const SELLER_PERMISSION_KEY = 'sellerPermission';
/** Opens a route to sellers only when their account has this permission (ADMIN always passes). */
export const SellerPermission = (permission: PermissionKey) => SetMetadata(SELLER_PERMISSION_KEY, permission);
