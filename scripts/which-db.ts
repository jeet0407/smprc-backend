import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const result = await prisma.$queryRawUnsafe<any[]>(`
    SELECT current_database(), current_schema();
  `);
  console.log(result);
}

main().finally(() => prisma.$disconnect());
