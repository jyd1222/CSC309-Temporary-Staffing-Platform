/*
 * Complete this script so that it is able to add a superuser to the database
 * Usage example: 
 *   node prisma/createsu.js clive123 clive.su@mail.utoronto.ca SuperUser123!
 */
'use strict';

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');

const prisma = new PrismaClient();

function usage() {
  console.error('usage: node prisma/createsu.js utorid email password');
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    password.length <= 20 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

async function main() {
  const [, , utorid, email, password] = process.argv;
  if (!utorid || !email || !password) {
    usage();
    process.exit(1);
  }

  if (!isValidEmail(email)) {
    console.error('error: invalid email format.');
    process.exit(1);
  }

  if (!isValidPassword(password)) {
    console.error(
      'error: password must be 8-20 chars, include uppercase/lowercase/number/special.'
    );
    process.exit(1);
  }

  const password_hash = await bcrypt.hash(password, 10);
  try {
    const account = await prisma.account.create({
      data: {
        role: 'admin',
        email,
        password_hash,
        activated: true,
        reset_used: true,
        admin: {
          create: {
            utorid,
          },
        },
      },
      select: {
        id: true,
        email: true,
        role: true,
        activated: true,
      },
    });

    console.log(JSON.stringify(account, null, 2));
  } catch (err) {
    console.error(`error: ${err.message}`);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
