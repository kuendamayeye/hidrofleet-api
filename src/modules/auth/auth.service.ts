import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { AuthUser, Organization, SafeUser, User } from '../../common/types';
import { newId, nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import { DEMO_ORG_ID, DEMO_PASSWORD } from '../../database/seed';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  UpdateProfileDto,
} from './auth.dto';

export function toSafeUser(user: User): SafeUser {
  const {
    passwordHash: _passwordHash,
    resetToken: _resetToken,
    resetTokenExpires: _resetTokenExpires,
    ...safe
  } = user;
  return safe;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private organizationFor(organizationId: string): Organization {
    const org = this.db
      .collection('organizations')
      .find((item) => item.id === organizationId);
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async login(dto: LoginDto) {
    const user = this.db
      .collection('users')
      .find((item) => item.email.toLowerCase() === dto.email.toLowerCase());
    if (!user || !user.active) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const valid = bcrypt.compareSync(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid email or password');
    this.db.update('users', user.id, { lastLoginAt: nowIso() });
    return this.issueSession(user);
  }

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase().trim();
    if (this.db.collection('users').some((u) => u.email.toLowerCase() === email)) {
      throw new ConflictException('An account with this email already exists');
    }
    const joinDemo = dto.useDemoWorkspace === true;
    let organizationId = DEMO_ORG_ID;
    let role: User['role'] = 'fleet_manager';

    if (!joinDemo) {
      const companyName = (dto.companyName ?? '').trim();
      if (!companyName) {
        throw new BadRequestException(
          'Company name is required when creating a new workspace, or choose the demo workspace.',
        );
      }
      const id = newId('org');
      const slug = companyName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 50);
      this.db.insert('organizations', {
        id,
        name: companyName,
        slug: slug || id,
        country: 'Angola',
        currency: 'AOA',
        timezone: 'Africa/Luanda',
        industry: 'Heavy-duty logistics',
        plan: 'Prototype',
        createdAt: nowIso(),
      });
      organizationId = id;
      role = 'administrator';
    }

    const user: User = {
      id: newId('usr'),
      email,
      passwordHash: bcrypt.hashSync(dto.password, 10),
      fullName: dto.fullName.trim(),
      role,
      organizationId,
      jobTitle: dto.jobTitle?.trim() || (role === 'administrator' ? 'Administrator' : 'Fleet Manager'),
      active: true,
      createdAt: nowIso(),
      lastLoginAt: nowIso(),
    };
    this.db.insert('users', user);
    return this.issueSession(user);
  }

  private async issueSession(user: User) {
    const payload: AuthUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
      fullName: user.fullName,
    };
    const accessToken = await this.jwt.signAsync(payload);
    return {
      accessToken,
      user: toSafeUser(user),
      organization: this.organizationFor(user.organizationId),
    };
  }

  me(userId: string) {
    const user = this.db.findById<User>('users', userId);
    if (!user || !user.active) throw new UnauthorizedException('Account not available');
    return {
      user: toSafeUser(user),
      organization: this.organizationFor(user.organizationId),
    };
  }

  updateProfile(user: AuthUser, dto: UpdateProfileDto) {
    const patch: Partial<User> = {};
    if (dto.fullName !== undefined) patch.fullName = dto.fullName.trim();
    if (dto.jobTitle !== undefined) patch.jobTitle = dto.jobTitle.trim();
    if (dto.phone !== undefined) patch.phone = dto.phone.trim();
    const updated = this.db.update('users', user.id, patch);
    if (!updated) throw new NotFoundException('User not found');
    return toSafeUser(updated);
  }

  changePassword(user: AuthUser, dto: ChangePasswordDto) {
    const record = this.db.findById<User>('users', user.id);
    if (!record) throw new NotFoundException('User not found');
    if (!bcrypt.compareSync(dto.currentPassword, record.passwordHash)) {
      throw new BadRequestException('Current password is incorrect');
    }
    this.db.update('users', user.id, {
      passwordHash: bcrypt.hashSync(dto.newPassword, 10),
    });
    return { message: 'Password updated' };
  }

  forgotPassword(email: string) {
    const user = this.db
      .collection('users')
      .find((item) => item.email.toLowerCase() === email.toLowerCase());
    // Do not reveal whether the account exists.
    const generic = {
      message:
        'If an account exists for this email, password reset instructions have been generated.',
    };
    if (!user) return generic;
    const token = randomBytes(24).toString('hex');
    this.db.update('users', user.id, {
      resetToken: token,
      resetTokenExpires: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });
    const demoMode = this.config.get<boolean>('demoMode');
    return {
      ...generic,
      ...(demoMode
        ? {
            demoResetToken: token,
            notice:
              'Demo mode: no email is sent. Use the token below to open the reset form.',
          }
        : {}),
    };
  }

  resetPassword(token: string, password: string) {
    const user = this.db
      .collection('users')
      .find((item) => item.resetToken === token);
    if (
      !user ||
      !user.resetTokenExpires ||
      new Date(user.resetTokenExpires).getTime() < Date.now()
    ) {
      throw new BadRequestException('Reset token is invalid or has expired');
    }
    this.db.update('users', user.id, {
      passwordHash: bcrypt.hashSync(password, 10),
      resetToken: undefined,
      resetTokenExpires: undefined,
    });
    return { message: 'Password reset successfully. You can now sign in.' };
  }

  demoAccounts() {
    const demoMode = this.config.get<boolean>('demoMode');
    if (!demoMode) return { enabled: false, accounts: [], password: null };
    return {
      enabled: true,
      password: DEMO_PASSWORD,
      accounts: this.db
        .collection('users')
        .filter((user) => user.organizationId === DEMO_ORG_ID)
        .map((user) => ({
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          jobTitle: user.jobTitle,
        })),
    };
  }
}
