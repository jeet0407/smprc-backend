// /* eslint-disable @typescript-eslint/no-unsafe-assignment */
// import 'dotenv/config';
// import { PrismaClient, UserRole } from '@prisma/client';
// import * as bcrypt from 'bcrypt';

// const prisma = new PrismaClient(); // ✅ Prisma 6 supports this

// async function main() {
//   // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
//   const passwordHash = await bcrypt.hash('admin123', 12);

//   await prisma.user.upsert({
//     where: { email: 'jeetndl47@gmail.com' },
//     update: {},
//     create: {
//       name: 'sa',
//       email: 'jeetndl47@gmail.com',
//       passwordHash,
//       role: UserRole.SUPER_ADMIN,
//     },
//   });

//   console.log('✅ Super admin seeded');
// }

// main()
//   .catch(console.error)
//   .finally(() => prisma.$disconnect());

// // run this
// // npx ts-node src/prisma/seed.ts
