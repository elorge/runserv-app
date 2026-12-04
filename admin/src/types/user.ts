// admin-web/src/types/user.ts
export interface User {
  id: string;
  email: string;
  phone: string;
  password?: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  profileImage?: string;
  isVerified: boolean;
  isActive: boolean;
  isSuspended: boolean;
  suspendedAt?: string;
  suspendedBy?: string;
  suspensionReason?: string;
  createdAt: string;
  updatedAt: string;
  /** Only set for DRIVER / DELIVERY_PARTNER accounts (null otherwise). */
  applicationStatus?: ApplicationStatus | null;
}

export type ApplicationStatus = 'NOT_STARTED' | 'DOCS_PENDING' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED';

export enum UserRole {
  CUSTOMER = 'CUSTOMER',
  DRIVER = 'DRIVER',
  DELIVERY_PARTNER = 'DELIVERY_PARTNER',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
  MODERATOR = 'MODERATOR',
  SUPPORT = 'SUPPORT',
}

export interface CreateUserDTO {
  email: string;
  phone: string;
  password: string;
  firstName: string;
  lastName: string;
  role: UserRole;
}

export interface UpdateUserDTO {
  firstName?: string;
  lastName?: string;
  phone?: string;
  profileImage?: string;
}