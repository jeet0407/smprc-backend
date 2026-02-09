import 'dotenv/config';
import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

type InstitutionalUserSeed = {
  name: string;
  email: string;
  role: UserRole;
};

// Temporary password for initial setup
// Users MUST reset this on first login using forgot-password flow
const TEMP_PASSWORD = 'pass12345';

// These four office users are built-in and created by default
// They cannot be created by admin - they are seeded here
const INSTITUTIONAL_USERS: InstitutionalUserSeed[] = [
  {
    name: 'Office Clerk',
    email: 'office.clerk@svnit.ac.in',
    role: UserRole.OFFICE_CLERK,
  },
  {
    name: 'Chairman F & SW',
    email: 'chairman.fs@svnit.ac.in',
    role: UserRole.CHAIRMAN_F_SW,
  },
  {
    name: 'Associate Dean (SW)',
    email: 'associate.dean.sw@svnit.ac.in',
    role: UserRole.ASSOCIATE_DEAN_SW,
  },
  {
    name: 'Dean (Students Welfare)',
    email: 'dean.sw@svnit.ac.in',
    role: UserRole.DEAN_SW,
  },
];

async function seedInstitutionalUsers() {
  const passwordHash = await bcrypt.hash(TEMP_PASSWORD, 12);

  console.log('🔐 Temporary password for office users:', TEMP_PASSWORD);
  console.log('⚠️  Users must reset password on first login\n');

  for (const user of INSTITUTIONAL_USERS) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: {
        name: user.name,
        role: user.role,
        isActive: true,
        mustResetPassword: true,
      },
      create: {
        name: user.name,
        email: user.email,
        passwordHash,
        role: user.role,
        isActive: true,
        mustResetPassword: true,
      },
    });

    console.log(`✅ ${user.role.padEnd(22)} | ${user.email}`);
  }
}

async function main() {
  console.log('\n🌱 Seeding institutional office users...\n');
  await seedInstitutionalUsers();
  console.log('\n🎉 Seeding complete!\n');
  console.log(
    '📝 Note: Office users must use forgot-password flow to set their password',
  );
  console.log('   Visit: /forgot-password and enter their email\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
