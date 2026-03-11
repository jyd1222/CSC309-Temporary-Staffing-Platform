'use strict';

const express = require("express");
const { rmSync } = require("fs");
const { now } = require("mongoose");
const { RemoteSocket } = require("socket.io");

function create_app() {
    const app = express();
    app.use(express.json());
    const bcrypt = require("bcrypt");

    // REGISTER NEW USER CALL.
    app.route("/users")
    .post(async (req, res) => {
        const curr = new Date();
        const expiresAt = new Date(curr.getTime() + 1000*60*60*24*7);
        // 1: find if an laready existing account.
        const {first_name, last_name, email, password, phone_number, postal_address, birthday} = req.body;
        if (!first_name || !last_name || !email || !password) {
            res.status(400).json({message: "Payload missing one or more required fields"});
            return;
        }
        const e = await prisma.account.findUnique({where: {email: email}});
        if (e) {
            res.status(409).json({message: "An account with this email already exists."});
            return;
        }
        // check password
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{8,20}$/;
        if (!pwdRegex.test(password)) {
            res.status(400).json({message: "Password is missing one or more requirements."});
            return;
        }
        if (!emailRegex.test(email)) {
            res.status(400).json({message: "Incorrect email format"});
            return;
        }
        if (birthday) {
            if (!dateRegex.test(birthday)) {
                res.status(400).json({message: "Birthday is in wrong format"});
                return;
            }
            if (isNaN(new Date(birthday).getTime())) {
                res.status(400).json({message: "Birthday is invalid"});
                return;
            }
        }
        const hashedPwd = await bcrypt.hash(password,8);
        const newUser = await prisma.user.create({
            data: {
                firstName: first_name,
                lastName: last_name,
                birthday: birthday || "1970-01-01",
                linkedAccount: {
                    create: {
                        email: email,
                        password: hashedPwd,
                        phoneNumber: phone_number || "",
                        postalAddress: postal_address || "",
                        expiresAt: expiresAt,
                        role: "regular"
                    }
                }
            },
            include: {linkedAccount:true}
        });
        res.status(201).json({
            id: newUser.linkedAccount.id,
            first_name: newUser.firstName,
            last_name: newUser.lastName,
            email: newUser.linkedAccount.email,
            activated: newUser.linkedAccount.activated,
            role: newUser.linkedAccount.role,
            phone_number: newUser.linkedAccount.phoneNumber,
            postal_address: newUser.linkedAccount.postalAddress,
            birthday: newUser.birthday,
            createdAt: newUser.linkedAccount.createdAt,
            resetToken: newUser.linkedAccount.resetToken,
            expiresAt: newUser.linkedAccount.expiresAt 
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });


    // request doesnt match shiet
    app.use((req, res) => {
        res.status(404).json({message: "Not Found."});
    })
    return app;
}

module.exports = { create_app };