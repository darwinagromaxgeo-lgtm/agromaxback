import type { PermissionOverrides } from '../permissions';

export interface UserBranchAssignment {
  branchId: string;
  role: string;
}

export interface UserEntity {
  id?: string;
  username: string;
  email?: string;
  password: string;
  fullName: string;
  role: string;
  branchAssignments?: UserBranchAssignment[];
  canTransferStock?: boolean;
  /** Per-user changes to the role's permissions (see domain/permissions.ts). */
  permissions?: PermissionOverrides;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
