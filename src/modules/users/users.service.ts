import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { Role, User } from '../../common/types';
import { newId, nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import { toSafeUser } from '../auth/auth.service';
import { CreateUserDto, UpdateUserDto } from '../auth/auth.dto';

@Injectable()
export class UsersService {
  constructor(private readonly db: DatabaseService) {}

  list(organizationId: string) {
    return this.db
      .collection('users')
      .filter((user) => user.organizationId === organizationId)
      .map(toSafeUser)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  create(organizationId: string, dto: CreateUserDto) {
    const email = dto.email.toLowerCase().trim();
    const existing = this.db
      .collection('users')
      .find((user) => user.email.toLowerCase() === email);
    if (existing) throw new ConflictException('A user with this email already exists');
    const user: User = {
      id: newId('usr'),
      email,
      passwordHash: bcrypt.hashSync(dto.password, 10),
      fullName: dto.fullName,
      role: dto.role,
      organizationId,
      jobTitle: dto.jobTitle,
      active: true,
      createdAt: nowIso(),
    };
    this.db.insert('users', user);
    return toSafeUser(user);
  }

  update(organizationId: string, id: string, dto: UpdateUserDto) {
    const user = this.db.findById<User>('users', id);
    if (!user || user.organizationId !== organizationId) {
      throw new NotFoundException('User not found');
    }
    const updated = this.db.update('users', id, {
      ...(dto.role ? { role: dto.role as Role } : {}),
      ...(dto.active !== undefined ? { active: dto.active } : {}),
      ...(dto.jobTitle !== undefined ? { jobTitle: dto.jobTitle } : {}),
    });
    return toSafeUser(updated as User);
  }

  deactivate(organizationId: string, id: string, requesterId: string) {
    if (id === requesterId) {
      throw new NotFoundException('You cannot deactivate your own account');
    }
    const user = this.db.findById<User>('users', id);
    if (!user || user.organizationId !== organizationId) {
      throw new NotFoundException('User not found');
    }
    this.db.update('users', id, { active: false });
    return { message: 'User deactivated' };
  }
}
