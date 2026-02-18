import { BadRequestException } from '@nestjs/common';

export function validateFileType(mimetype: string, allowed: string[]) {
  if (!allowed.includes(mimetype)) {
    throw new BadRequestException('Invalid file type');
  }
}

export function validateFileSize(size: number, maxSize: number) {
  if (size > maxSize) {
    throw new BadRequestException(
      `File too large. Max ${maxSize / 1024 / 1024} MB`,
    );
  }
}
