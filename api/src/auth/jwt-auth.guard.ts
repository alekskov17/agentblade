import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthUser } from './auth-user.interface';
import { IS_PUBLIC_KEY } from './public.decorator';

interface AuthenticatedRequest {
  user?: AuthUser;
  header(name: string): string | undefined;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const internalToken = process.env.INTERNAL_API_TOKEN || '';
    if (internalToken && request.header('x-internal-api-key') === internalToken) return true;

    const [scheme, token] = request.header('authorization')?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Требуется авторизация');

    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; email: string; name: string }>(token);
      request.user = { id: payload.sub, email: payload.email, name: payload.name };
      return true;
    } catch {
      throw new UnauthorizedException('Сессия истекла или недействительна');
    }
  }
}
