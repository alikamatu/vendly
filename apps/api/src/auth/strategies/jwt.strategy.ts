import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth.service';
import { extractAuthCookie } from '../auth-security.util';

function extractJwtFromRequest(req: any): string | null {
  const fromHeader = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
  if (fromHeader) return fromHeader;

  const fromCookie = extractAuthCookie(req);
  if (fromCookie) return fromCookie;

  // Legacy EventSource fallback strictly limited to SSE order stream
  const path = String(req?.path || req?.url || '').split('?')[0];
  if (path === '/orders/stream') {
    return ExtractJwt.fromUrlQueryParameter('token')(req);
  }

  return null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
    private authService: AuthService,
  ) {
    super({
      jwtFromRequest: extractJwtFromRequest,
      ignoreExpiration: false,
      secretOrKey: configService.get('JWT_SECRET') || '',
      passReqToCallback: true,
    });
  }

  async validate(req: any, payload: any) {
    const token = extractJwtFromRequest(req);
    if (token && this.authService.isTokenBlacklisted(token)) {
      throw new UnauthorizedException('Token revoked');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user) {
      throw new UnauthorizedException();
    }
    return { id: user.id, email: user.email, role: user.role };
  }
}
