import { Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './auth-user.interface';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async onModuleInit() {
    const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = String(process.env.ADMIN_PASSWORD || '');
    if (!email || !password) {
      this.logger.warn('ADMIN_EMAIL/ADMIN_PASSWORD are not set; automatic admin creation is disabled');
      return;
    }
    if (password.length < 8) {
      this.logger.error('ADMIN_PASSWORD must contain at least 8 characters');
      return;
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) return;
    await this.prisma.user.create({
      data: {
        email,
        name: String(process.env.ADMIN_NAME || 'Administrator').trim() || 'Administrator',
        passwordHash: await hash(password, 12),
      },
    });
    this.logger.log(`Administrator account created: ${email}`);
  }

  async login(input: LoginDto) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status !== 'active' || !(await compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException('Неверный email или пароль');
    }
    return this.createSession(user);
  }

  private createSession(user: { id: string; email: string; name: string }) {
    const safeUser: AuthUser = { id: user.id, email: user.email, name: user.name };
    return {
      accessToken: this.jwt.sign({ sub: user.id, email: user.email, name: user.name }),
      user: safeUser,
    };
  }
}
