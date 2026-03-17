const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const prisma = new PrismaClient();
const uuid = require("uuid");
const jwt = require("jsonwebtoken");
const {auth, adminCheck} = require("./auth");
const router = Router();
const multer = require("multer");
const fs = require("fs");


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
            role: newBusiness.linkedAccount.role,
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
    .get(async (req, res) => {
        const {keyword, activated, verified, sort, order, page, limit} = req.query;
        const token = req.headers["authorization"]?.split(" ")[1];
        if (token) {
            try {
                req.user = jwt.verify(token,process.env.JWT_SECRET);
            } catch {}
        }
        let c1 = (activated !== undefined || verified !== undefined || sort === "owner_name");
        let c2 = !req.user || req.user.role !== "administrator";
        if (c1 && c2) {
            return res.status(400).json({message: "Cannot target these params as non admin"});
        }
        const where = {};
        if (keyword) {
            where.OR = [
                {name : {contains: keyword}},
                {linkedAccount: {email: {contains: keyword}}},
                {linkedAccount: {postalAddress: {contains: keyword}}},
                {linkedAccount: {phoneNumber: {contains: keyword}}},
            ];
        }
        if (!c2 && keyword) {
            where.OR.push({ownerName: {contains: keyword}});
        }
        if (activated !== undefined) {
            where.linkedAccount = {...where.linkedAccount, activated: (activated === "true")};
        }
        if (verified !== undefined) {
            where.verified = (verified === "true");
        }
        let orderBy = undefined;
        let _ord = (order == "desc") ? "desc" : "asc";
        if (sort === "business_name") {
            orderBy = {name: _ord};
        } else if (sort === "email") {
            orderBy = {linkedAccount : {email: _ord}};
        } else if (sort === "owner_name" && !c2) {
            orderBy = {ownerName: _ord};
        }
        const nPage = parseInt(page) || 1;
        const nLim = parseInt(limit) || 10;
        const skip = (nPage-1)*nLim;
        const [count, grabbed] = await Promise.all([
            prisma.business.count({where}),
            prisma.business.findMany({
                where,
                take: nLim,
                skip,
                include: {linkedAccount:true},
                orderBy
            })
        ]);
        res.status(200).json({
            count: count,
            results: grabbed.map(g => {
                const mg = {
                    id: g.accountId,
                    business_name: g.name,
                    email: g.linkedAccount.email,
                    role: g.linkedAccount.role,
                    phone_number: g.linkedAccount.phoneNumber,
                    postal_address: g.linkedAccount.postalAddress
                };
                if (!c2) {
                    mg.owner_name = g.ownerName;
                    mg.verified = g.verified;
                    mg.activated = g.linkedAccount.activated;
                }
                return mg;
            })
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, _) => {
        if (file.mimetype === "image/png" || file.mimetype === "image/jpeg") {
            _(null, true);
        } else { _(new Error("Only PDF documents allowed as uploads"), false);}

    }
});
router.route("/me/avatar")
    .put(auth, (req, res, next) => {
        upload.single("file")(req, res, (e) => {
            if (e) {
                return res.status(400).json({message: "Invalid file type"});
            }
            next();
        });
        }, async (req, res) => {
            // ts is .jpg not .jpeg
            if (!req.file) {
                return res.status(400).json({message: "No file uploaded"});
            }
            if (req.user.role !== "business") {
                return res.status(403).json({message: "You are not a business"});
            }
            let base = (req.file.mimetype == "image/png") ? ".png" : ".jpg";
            let destDir = `uploads/businesses/${req.user.id}`;
            fs.mkdirSync(destDir, {recursive:true});
            fs.writeFileSync(`${destDir}/avatar${base}`, req.file.buffer);
            let imgpath = `/${destDir}/avatar${base}`;
            await prisma.business.update({
                where: {accountId: req.user.id},
                data: {avatar: imgpath}
            }); 
            res.status(200).json({avatar: imgpath});
        })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me/jobs/:jobId")
    .patch(auth, async (req, res) => {
        res.status(404).json({message: "not found"});
    })
    .delete(auth, async (req, res) => {
        res.status(404).json({message: "not found"});
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me/jobs")
    .post(auth, async (req, res) => {
        res.status(404).json({message: "not found"});
    })
    .get(auth, async (req, res) => {
        res.status(404).json({message: "not found"});
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me")
    .get(auth, async (req, res) => {
        // empty payload
        if (req.user.role !== "business") {
            return res.status(403).json({message: "Not a business broski"});
        }
        const found = await prisma.business.findUnique({where: {accountId: req.user.id}, include: {linkedAccount: true}});
        if (!found) {
            return res.status(404).json({message: "Business with this id not found"});
        }
        // tests expects owner name wtf?
        res.status(200).json({
            id: req.user.id,
            business_name: found.name,
            owner_name: found.ownerName,
            email: found.linkedAccount.email,
            role: found.linkedAccount.role,
            phone_number: found.linkedAccount.phoneNumber,
            postal_address: found.linkedAccount.postalAddress,
            location: {
                lon: found.locationLong,
                lat: found.locationLat
            },
            avatar: found.avatar,
            biography: found.biography,
            activated: found.linkedAccount.activated,
            verified: found.verified,
            createdAt: found.linkedAccount.createdAt
        });
    })
    .patch(auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "Not a business broski"});
        }
        const found = await prisma.business.findUnique({where: {accountId: req.user.id}, include: {linkedAccount: true}});
        if (!found) {
            return res.status(404).json({message: "Business with this id not found"});
        }
        const {business_name, owner_name, phone_number, postal_address, location, avatar, biography} = req.body;
        let bd = {};
        let ac = {}
        let resp = {id: req.user.id};
        if (business_name !== undefined) {bd.name = business_name; resp.business_name = business_name;}
        if (owner_name !== undefined) {bd.ownerName = owner_name; resp.owner_name = owner_name;}
        if (phone_number !== undefined) {ac.phoneNumber = phone_number; resp.phone_number = phone_number;}
        if (postal_address !== undefined) {ac.postalAddress = postal_address; resp.postal_address = postal_address;}
        if (avatar !== undefined) {bd.avatar = avatar; resp.avatar = avatar;}
        if (biography !== undefined) {bd.biography = biography; resp.biography = biography;}
        if (location !== undefined) {
            if (typeof location.lon !== "number" || typeof location.lat !== "number") {
                return res.status(400).json({message: "invalid location"});
            }
            if (Math.abs(location.lon) > 180 || Math.abs(location.lat) > 90) {
                return res.status(400).json({message: "invalid loc numbers"});
            }
            bd.locationLong = location.lon;
            bd.locationLat = location.lat;
            resp.location = {lon: location.lon, lat: location.lat};
        }
        if (Object.keys(bd).length > 0) {
            await prisma.business.update({where: {accountId: req.user.id}, data: bd});
        }
        if (Object.keys(ac).length > 0) {
            await prisma.account.update({where: {id: req.user.id}, data: ac});
        }
        res.status(200).json(resp);
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:businessId/verified")
    .patch(auth, adminCheck, async (req, res) => {
        let bId = parseInt(req.params.businessId);
        if (isNaN(bId)) {
            return res.status(400).json({message: "Bad request"});
        }
        const found = await prisma.business.findUnique({where: {accountId: bId}, include: {linkedAccount: true}});
        if (!found) {
            return res.status(404).json({message: "Business not found"});
        }
        const {verified} = req.body;
        if (typeof verified !== "boolean") {
            return res.status(400).json({message: "invalid params"});
        }
        await prisma.business.update({
            where: {accountId: bId},
            data: {verified}
        });

        res.status(200).json({
            id: bId,
            business_name: found.name,
            owner_name: found.ownerName,
            email: found.linkedAccount.email,
            activated: found.linkedAccount.activated,
            verified: verified,
            role: found.linkedAccount.role,
            phone_number: found.linkedAccount.phoneNumber,
            postal_address: found.linkedAccount.postalAddress
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:businessId")
    .get(async (req, res) => {
        let bId = parseInt(req.params.businessId);
        if (isNaN(bId)) {
            return res.status(400).json({message: "Bad request"});
        }
        const found = await prisma.business.findUnique({where: {accountId: bId}, include: {linkedAccount: true}});
        if (!found) {
            return res.status(404).json({message: "Business not found"});
        }
        const token = req.headers["authorization"]?.split(" ")[1];
        if (token) {
            try {
                req.user = jwt.verify(token,process.env.JWT_SECRET);
            } catch {}
        }
        let resp = {
            id: found.accountId,
            business_name: found.name,
            email: found.linkedAccount.email,
            role: found.linkedAccount.role,
            phone_number: found.linkedAccount.phoneNumber,
            postal_address: found.linkedAccount.postalAddress,
            location: {
                lon: found.locationLong,
                lat: found.locationLat
            },
            avatar: found.avatar,
            biography: found.biography,
        }
        if (req.user?.role === "administrator") {
            resp.owner_name = found.ownerName;
            resp.activated = found.linkedAccount.activated;
            resp.verified = found.verified;
            resp.createdAt = found.linkedAccount.createdAt;
        }
        res.status(200).json(resp);
    }) 
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

module.exports = router;
