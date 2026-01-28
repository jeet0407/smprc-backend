// src/types/express.d.ts
import { UserRole } from '@prisma/client';

declare global {
  namespace Express {
    interface User {
      id: string;
      role: UserRole;
      clubId?: string | null;
    }

    interface Request {
      user?: User;
      cookies?: Record<string, string>;
    }
  }
}

export {};
