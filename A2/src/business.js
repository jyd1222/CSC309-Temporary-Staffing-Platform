const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const { randomUUID } = require("crypto");
const prisma = new PrismaClient();
const uuid = require("uuid");

const router = Router();

router.route("/")
    .post(async (req, res) => {
        const {business_name, owner_name, 
            email, password, phone_number, 
            postal_address, location} = req.body;

        if (!business_name || !owner_name
            || !email || !password || !phone_number
            || !postal_address || !location) {
                return res.status(400).json({message: "Missing params"});
            }

        const e = await prisma.account.findUnique({where: {email}});
        if (e) {
            return res.status(409).json({message: "Account with this email already exists"});
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            res.status(400).json({message: "Incorrect email format"});
            return;
        }
        const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{8,20}$/;
        if (!pwdRegex.test(password)) {
            res.status(400).json({message: "Password is missing one or more requirements."});
            return;
        }
        const hashedPwd = await bcrypt.hash(password,8);
        // error checking location keys
        if (typeof location.lon !== "number" || typeof location.lat !== "number") {
            return res.status(400).json({message: "bad request"});
        }
        if (Math.abs(location.lon) > 180 || Math.abs(location.lat) > 90) {
            return res.status(400).json({message: "Incorrect location range"});
        }
        const curr = new Date();
        const expiresAt = new Date(curr.getTime() + 1000*60*60*24*7);
        const newBusiness = await prisma.business.create({
            data: {
                name: business_name,
                ownerName: owner_name,
                linkedAccount: {
                    create: {
                        email: email,
                        password: hashedPwd,
                        phoneNumber: phone_number,
                        postalAddress: postal_address,
                        role: "business",
                        expiresAt: expiresAt,
                        resetToken: uuid.v4()
                    }
                },
                locationLong: location.lon,
                locationLat: location.lat
            },
            include: {linkedAccount: true}
        });
        res.status(201).json({
            id: newBusiness.accountId,
            business_name: newBusiness.name,
            owner_name: newBusiness.ownerName,
            email: newBusiness.linkedAccount.email,
            activated: newBusiness.linkedAccount.activated,
            verified: newBusiness.verified,
            role: newBusiness.role,
            phone_number: newBusiness.linkedAccount.phoneNumber,
            postal_address: newBusiness.linkedAccount.postalAddress,
            location: {
                lon: newBusiness.locationLong,
                lat: newBusiness.locationLat
            },
            createdAt: newBusiness.linkedAccount.createdAt,
            resetToken: newBusiness.linkedAccount.resetToken,
            expiresAt: newBusiness.linkedAccount.expiresAt
        })
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });
module.exports = router;
