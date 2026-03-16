const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const prisma = new PrismaClient();

const router = Router();

router.route("/")
    .post(async (req, res) => {
        const {business_name, owner_name, email, 
            password, phone_number,
             postal_address, location} = req.body;
            
        if (!business_name || !owner_name || !email
            || !password || !phone_number || !postal_address 
            || !location) {
                return res.status(400).json({message: "Bad request"});
        }
        if (typeof location.lon !== "number" || typeof location.lat !== "number") {
            return res.status(400).json({message: "Invalid location params"});
        }

        const e = await prisma.account.findUnique({where: {email: email}});
        if (e) {
            return res.status(409).json({message: "A business with this email is already registered"});
        }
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
        const hashedPwd = await bcrypt.hash(password,8);
        const curr = new Date();
        const expiresAt = new Date(curr.getTime() + 1000*60*60*24*7);

        const newB = await prisma.business.create({
            data: {
                name: business_name,
                ownerName: owner_name,
                locationLong: location.lon,
                locationLat: location.lat,
                linkedAccount: {
                    create: {
                        email: email,
                        password: hashedPwd,
                        phoneNumber: phone_number,
                        postalAddress: postal_address,
                        expiresAt: expiresAt,
                        role: "business"
                    }
                }
            },
            include: {linkedAccount:true}
        });
        res.status(201).json({
            id: newB.accountId,
            business_name: newB.name,
            owner_name: newB.ownerName,
            email: newB.linkedAccount.email,
            activated: false,
            verified: false,
            role: "business",
            phone_number: newB.linkedAccount.phoneNumber,
            postal_address: newB.linkedAccount.postalAddress,
            location: {
                lon: newB.locationLong,
                lat: newB.locationLat 
            },
            createdAt: newB.linkedAccount.createdAt,
            resetToken: newB.linkedAccount.resetToken,
            expiresAt: newB.linkedAccount.expiresAt 
        });
    })
    .get(async (req, res) => {
        const token = req.headers["authorization"]?.split(" ")[1];
        try {
            req.user = jwt.verify(token,process.env.JWT_SECRET);
        } catch {}
        const {keyword, activated, verified, sort, order, page, limit} = req.query;
        if ((activated || verified) && req.user?.role !== "administrator") {
            return res.status(400).json({message: "You cannot filter on admin only params"});
        }
        const where = {}
        if (keyword) {
            where.OR = [
                {name: {contains: keyword}},
                {linkedAccount: {email: {contains: keyword}}},
                {linkedAccount: {postalAddress: {contains: keyword}}},
                {linkedAccount: {phoneNumber: {contains: keyword}}},
            ];
            if (req.user?.role === "administrator") {
                where.OR.push({ownerName: {contains: keyword}});
            }
        }
        if (activated !== undefined) {
            where.linkedAccount = { ...where.linkedAccount, activated: activated === "true"};
        }
        if (verified !== undefined) {
            where.verified = (verified === "true");
        }
        if (req.user?.role !== "administrator" && sort === "owner_name") {
            // not allowed
            return res.status(400).json({mesage: "Non admin cant sort by owner name"});
        }
        let orderBy = undefined;
        let x= order === "desc" ? "desc" : "asc";
        if (sort === "business_name") {
            orderBy = {name: x};
        } else if (sort === "email") {
            orderBy = {linkedAccount: {email: x}};
        } else if (sort === "owner_name") {
            orderBy = {ownerName: x};
        }

        const nPage = parseInt(page) || 1;
        const nLim = parseInt(limit) || 10;
        const skip = (nPage-1)*nLim;

        const [count, bus] = await Promise.all([
            prisma.business.count({where}),
            prisma.business.findMany({
                where,
                skip,
                take: nLim,
                include: {linkedAccount :true},
                orderBy
            })
        ]);
        res.status(200).json({
            count,
            results: bus.map(b => {
                const zz = {
                    id: b.accountId,
                    business_name: b.name,
                    email: b.linkedAccount.email,
                    role: "business",
                    phone_number: b.linkedAccount.phoneNumber,
                    postal_address: b.linkedAccount.postalAddress
                };
                if (req.user?.role === "administrator") {
                    zz.owner_name = b.ownerName;
                    zz.verified = b.verified;
                    zz.activated = b.linkedAccount.activated
                }
                return zz;
            })
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });


module.exports = router;
