import type { Role, UserProfile } from '@photos/shared';
import { EntitySchema } from 'typeorm';

interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  state: 'pending' | 'active' | 'rejected' | 'suspended';
  passwordTemporary: boolean;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export const users = new EntitySchema<User>({
  name: 'User',
  tableName: 'users',
  columns: {
    id: { type: 'uuid', primary: true },
    email: { type: 'varchar', length: 254, unique: true },
    name: { type: 'varchar', length: 80 },
    role: { type: 'varchar', length: 5, default: 'USER' },
    state: { type: 'text', default: 'active' },
    passwordTemporary: {
      name: 'password_temporary',
      type: 'boolean',
      default: false,
    },
    passwordHash: { name: 'password_hash', type: 'text', select: false },
    createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
    updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
  },
});

export function profile(user: User): UserProfile {
  const { id, email, name, role, createdAt } = user;
  return {
    id,
    email,
    name,
    role,
    createdAt: createdAt.toISOString(),
    passwordTemporary: user.passwordTemporary,
  };
}
