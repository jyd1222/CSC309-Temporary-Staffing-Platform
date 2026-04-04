const bcrypt = require("bcrypt");
const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const uuid = require("uuid");

const router = Router();
const {auth, adminCheck} = require("./auth");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { sysGlobals } = require("./sysglobals");
const { jobStatus } = require("./jobutils");

router.route("/")
    .post(async (req, res) => {
        const curr = new Date();
        const expiresAt = new Date(curr.getTime() + 1000*60*60*24*7);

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
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{8,20}$/;
        //if (!pwdRegex.test(password)) {
        //    res.status(400).json({message: "Password is missing one or more requirements."});
        //    return;
        //}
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
                        role: "regular",
                        resetToken: uuid.v4()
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
    .get(auth, adminCheck, async (req, res) => {
        const {keyword, activated, suspended, page, limit} = req.query;
        const pNum = parseInt(page) || 1;
        const pLimit = parseInt(limit) || 10;
        const skip = (pNum - 1) * pLimit;
        const where = { role: "regular"};
        if (keyword) {
            where.OR = [
                {user: {firstName:{contains:keyword}}},
                {user: {lastName:{contains:keyword}}},
                {email: {contains:keyword}},
                {postalAddress: {contains:keyword}},
                {phoneNumber: {contains:keyword}}
            ];
        }
        if (suspended !== undefined) {
            where.suspended = (suspended === "true");
        }
        if (activated !== undefined) {
            where.activated = (activated === "true");
        }
        const [accs, count] = await Promise.all([
            prisma.account.findMany({where, skip, take:pLimit, include: {user: true}}),
            prisma.account.count({where}),
        ]);
        res.status(200).json({
            count,
            results: accs.map(acc => ({
                id: acc.id,
                first_name :acc.user.firstName,
                last_name: acc.user.lastName,
                email: acc.email,
                activated: acc.activated,
                suspended: acc.suspended,
                role: acc.role,
                phone_number: acc.phoneNumber,
                postal_address: acc.postalAddress
            }))
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me/available")
    .patch(auth, async (req, res) => {
        // change availability status of user
        const {available} = req.body;
        const currUser = await prisma.user.findUnique({where: {accountId: req.user.id}, include: {linkedAccount: true}});
        if (!currUser) {
            return res.status(400).json({message: "User DNE"});
        }
        if (typeof available !== "boolean") {
            return res.status(400).json({message: "Bad request"});
        }
        if (available === true) {
            const _cc = await prisma.qualification.count({
                where: {userId: req.user.id, status: "approved"}
            });
            if ((currUser.linkedAccount.suspended || _cc === 0)) {
                return res.status(400).json({message: "Bad request"});
            }
        }
        const updateData = {available};
        if (available) {
            updateData.lastSeen = new Date();
        }
        await prisma.user.update({
            where: {accountId: req.user.id},
            data: updateData
        });
        res.status(200).json({available});
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });
//
const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, _) => {
        if (file.mimetype === "image/png" || file.mimetype === "image/jpeg") {
            _(null, true);
        } else { _(new Error("sub to my onlyIMGs"), false);}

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
            if (req.user.role !== "regular") {
                return res.status(403).json({message: "You are not a regular user"});
            }
            let base = (req.file.mimetype == "image/png") ? ".png" : ".jpg";
            let destDir = `uploads/users/${req.user.id}`;
            fs.mkdirSync(destDir, {recursive:true});
            fs.writeFileSync(`${destDir}/avatar${base}`, req.file.buffer);
            let imgpath = `/${destDir}/avatar${base}`;
            await prisma.user.update({
                where: {accountId: req.user.id},
                data: {avatar: imgpath}
            }); 
            res.status(200).json({avatar: imgpath});
        })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

//


const upload2 = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, _) => {
        if (file.mimetype === "application/pdf") {
            _(null, true);
        } else { _(new Error("sub to my onlyPDFs"), false);}

    }
});
router.route("/me/resume")
    .put(auth, (req, res, next) => {
        upload2.single("file")(req, res, (e) => {
            if (e) {
                return res.status(400).json({message: "Invalid file format"});
            }
            next();
        });
    }, async (req, res) => {
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "Invalid role"});
        }
        if (!req.file) {
            return res.status(400).json({message: "No file given"});
        }
        // file upload TBD multer
        const destDir = `uploads/users/${req.user.id}`;
        fs.mkdirSync(destDir, {recursive: true});
        fs.writeFileSync(`${destDir}/resume.pdf`, req.file.buffer);
        // 400: if the request is not valid multipart form data,
        // the file is missing, or the file type or size is invalid.
        await prisma.user.update({
            where: {accountId: req.user.id},
            data: { resume: `/${destDir}/resume.pdf`}
        });
        res.status(200).json({
            resume: `/${destDir}/resume.pdf`
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

// RESUME

router.route("/me")
    .get(auth, async (req, res) => {
        now = new Date();
        // req.user has the role and id.
        if (req.user.role !== "regular") {
            res.status(403).json({message: "Not a regular user"});
            return;
        }
        const user = await prisma.account.findUnique({where: {id: req.user.id},include: {user: true}});
        /////
        //// TODO: SYSTEM AVAILABILITY STUFF FOR user available ONLY CHANGE REPORT JSON.
        ////
        const aval = user.user.available && (now.getTime() - user.user.lastSeen.getTime()) < sysGlobals.availabilityTimeout * 1000;
        res.status(200).json({
            id: user.id,
            first_name: user.user.firstName,
            last_name: user.user.lastName,
            email: user.email,
            activated: user.activated,
            suspended: user.suspended,
            available: aval,
            role: user.role,
            phone_number: user.phoneNumber,
            postal_address: user.postalAddress,
            birthday: user.user.birthday,
            createdAt: user.createdAt,
            avatar: user.user.avatar,
            resume: user.user.resume,
            biography: user.user.biography
        });
    })
    .patch(auth, async (req, res) => {
        if (req.user.role !== "regular") {
            res.status(403).json({message: "Not a regular user"});
            return;
        }
        const {first_name, last_name, phone_number, postal_address, birthday, avatar, biography} = req.body;
        const ac = {}
        const u = {}
        if (first_name !== undefined) {
            u.firstName = first_name;
        }
        if (last_name !== undefined) {
            u.lastName = last_name;
        }
        if (phone_number !== undefined) {
            ac.phoneNumber = phone_number;
        }
        if (postal_address !== undefined) {
            ac.postalAddress = postal_address;
        }
        if (birthday !== undefined) {
            u.birthday = birthday;
        }
        if (avatar !== undefined) {
            u.avatar = avatar;
        }
        if (biography !== undefined) {
            u.biography = biography;
        }
        if (Object.keys(u).length > 0) {
            const _u = await prisma.user.update({where: {accountId: req.user.id}, data: u});
        }
        if (Object.keys(ac).length > 0) {
            const _ac = await prisma.account.update({where: {id: req.user.id}, data: ac});
        }
        const ans = {id: req.user.id};
        if (first_name !== undefined) ans.first_name = first_name;
        if (last_name !== undefined) ans.last_name = last_name;
        if (phone_number !== undefined) ans.phone_number = phone_number;
        if (postal_address !== undefined) ans.postal_address = postal_address;
        if (birthday !== undefined) ans.birthday = birthday;
        if (avatar !== undefined) ans.avatar = avatar;
        if (biography !== undefined) ans.biography = biography;
        res.status(200).json(ans);
    })
    .all((req,res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

// AI CITATION: This endpoint was written by Claude Opus 4.6
router.route("/me/jobs")
    .get(auth, async (req, res) => {
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "Not a regular user"});
        }

        const {scope, page, limit} = req.query;
        const nPage = parseInt(page) || 1;
        const nLim = parseInt(limit) || 10;
        const skip = (nPage - 1) * nLim;
        const currentScope = scope || "all";

        if (!["all", "current", "past"].includes(currentScope)) {
            return res.status(400).json({message: "Invalid scope"});
        }

        /*
         * The regular jobs board already covers open opportunities. This
         * companion endpoint focuses only on work that has been assigned to the
         * current regular user, so the frontend can separately show:
         * - current confirmed commitments (`filled`),
         * - historical work (`completed` and `canceled`).
         */
        const rows = await prisma.job.findMany({
            where: {workerId: req.user.id},
            include: {
                linkedBusiness: true,
                positionType: true,
                worker: true
            },
            orderBy: {
                startTime: "asc"
            }
        });

        const mapped = rows.map(job => ({
            id: job.id,
            status: jobStatus(job),
            position_type: {
                id: job.positionType.id,
                name: job.positionType.name
            },
            business: {
                id: job.linkedBusiness.accountId,
                business_name: job.linkedBusiness.name
            },
            salary_min: job.minSalary,
            salary_max: job.maxSalary,
            start_time: job.startTime,
            end_time: job.endTime,
            note: job.note,
            updatedAt: job.updatedAt
        }));

        const filtered = mapped.filter(job => {
            if (currentScope === "current") {
                return job.status === "filled";
            }
            if (currentScope === "past") {
                return job.status === "completed" || job.status === "canceled";
            }
            return true;
        });

        return res.status(200).json({
            count: filtered.length,
            results: filtered.slice(skip, skip + nLim)
        });
    })
    .all((req,res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:userId/suspended")
    .patch(auth, adminCheck, async (req, res) => {
        const userId = parseInt(req.params.userId);
        if (isNaN(userId)) {
            res.status(400).json({message: "Invalid user id"});
            return;
        }
        const {suspended} = req.body;
        if (typeof suspended !== "boolean") {
            res.status(400).json({message: "Incorrect data type for suspended"});
            return;
        }
        const user = await prisma.account.findUnique({where:{id: userId}});
        if (!user || user.role !== "regular") {
            res.status(404).json({message:"User doesn't exist"});
            return;
        }
        const update = await prisma.account.update({
            where: {id: userId},
            data: {suspended},
            include: {user: true}
        });
        res.status(200).json({
            id: update.id,
            first_name: update.user.firstName,
            last_name: update.user.lastName,
            email: update.email,
            activated: update.activated,
            suspended: update.suspended,
            role: update.role,
            phone_number: update.phoneNumber,
            postal_address: update.postalAddress
        });
    })
    .all((req,res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

// interest and invitation routing
router.route("/me/invitations")
    .get(auth, async (req, res) => {
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "Woah bro, not a user"});
        }
        const {page, limit} = req.query;
        let nP = parseInt(page) || 1;
        let nLim = parseInt(limit) || 10;
        let skip = (nP - 1)*nLim;
        // bysiness has invited the USER to express interest
        // ONLY WHERE USER DIDNT ALREADY SAY YES
        let where = {userId: req.user.id, candidateInterested: {not: true}, businessInterested: true};
        const [count, lst] = await Promise.all([
            prisma.interest.count({where}),
            prisma.interest.findMany({
                where, 
                take: nLim,
                skip,
                include: {
                    linkedJob: {
                        include: {
                            linkedBusiness: true,
                            positionType: true
                        }
                    }
                }
            })
        ]);

        res.status(200).json({
            count,
            results: lst.map(it => ({
                id: it.linkedJob.id,
                status: it.linkedJob.status,
                position_type: {
                    id: it.linkedJob.positionType.id,
                    name: it.linkedJob.positionType.name
                },
                business: {
                    id: it.linkedJob.linkedBusiness.accountId,
                    business_name: it.linkedJob.linkedBusiness.name
                },
                salary_min: it.linkedJob.minSalary,
                salary_max: it.linkedJob.maxSalary,
                start_time: it.linkedJob.startTime,
                end_time: it.linkedJob.endTime,
                updatedAt: it.linkedJob.updatedAt
            }))
        });
    })
    .all((req,res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });


router.route("/me/interests")
    .get(auth, async (req, res) => {
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "Woah bro, not a user"});
        }
        const {page, limit} = req.query;
        let nP = parseInt(page) || 1;
        let nLim = parseInt(limit) || 10;
        let skip = (nP - 1)*nLim;
        let where = {userId: req.user.id, candidateInterested: true};

        const [count, lst] = await Promise.all([
            prisma.interest.count({where}),
            prisma.interest.findMany({
                where, 
                take: nLim,
                skip,
                include: {
                    linkedJob: {
                        include: {
                            linkedBusiness: true,
                            positionType: true
                        }
                    }
                }
            })
        ]);
        
        res.status(200).json({
            count,
            results: lst.map(it => ({
                interest_id: it.id,
                mutual: it.businessInterested === true,
                job: {
                    id: it.linkedJob.id,
                    status: it.linkedJob.status,
                    position_type: {
                        id: it.linkedJob.positionType.id,
                        name: it.linkedJob.positionType.name
                    },
                    business: {
                        id: it.linkedJob.linkedBusiness.accountId,
                        business_name: it.linkedJob.linkedBusiness.name
                    },
                    salary_min: it.linkedJob.minSalary,
                    salary_max: it.linkedJob.maxSalary,
                    start_time: it.linkedJob.startTime,
                    end_time: it.linkedJob.endTime,
                    updatedAt: it.linkedJob.updatedAt
                }
            }))
        });
    })
    .all((req,res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

module.exports = router;
