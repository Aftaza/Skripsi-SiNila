import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/unifiedConfig';
import { UserRepository } from '../repositories/UserRepository';
import { JwtPayload } from '../types';

export class AuthService {
  constructor(private readonly userRepository: UserRepository) {}

  async register(email: string, password: string) {
    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      const error = new Error('Email already registered') as Error & { statusCode: number };
      error.statusCode = 409;
      throw error;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await this.userRepository.create({
      email,
      passwordHash,
    });

    return { id: user.id, email: user.email, role: user.role };
  }

  async login(email: string, password: string) {
    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      const error = new Error('Invalid credentials') as Error & { statusCode: number };
      error.statusCode = 401;
      throw error;
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      const error = new Error('Invalid credentials') as Error & { statusCode: number };
      error.statusCode = 401;
      throw error;
    }

    const payload: JwtPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
    };

    const token = jwt.sign(payload, config.auth.jwtSecret, {
      expiresIn: config.auth.jwtExpiresIn as string | number,
    } as jwt.SignOptions);

    return {
      token,
      user: { id: user.id, email: user.email, role: user.role },
    };
  }
}
