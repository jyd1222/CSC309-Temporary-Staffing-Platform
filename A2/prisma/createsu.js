/*
 * Complete this script so that it is able to add a superuser to the database
 * Usage example: 
 *   node prisma/createsu.js clive123 clive.su@mail.utoronto.ca SuperUser123!
 */
'use strict';

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const bcrypt = require("bcrypt");

async function intializeSuperuser() {
    const args = process.argv.slice(2);
    if (args.length !== 3) {
        console.log("Script usage: node prisma/createsu.js <utorid> <email> <password>");
        process.exit(1);
    }
    const [utorid, email, pwd] = args;
    const hashed = await bcrypt.hash(pwd,8);
    const admin = await prisma.administrator.create({
        data: {
            utorid,
            linkedAccount: {
                create: {
                    email,
                    password: hashed,
                    activated: true,
                    role: "administrator"
                }
            }
        },
        include: {linkedAccount: true}
    });
    console.log(`Activated superuser created: ${admin.utorid} with email: ${admin.linkedAccount.email}`);
}

intializeSuperuser();
// close prisma socket afterwards? will find out thru test
