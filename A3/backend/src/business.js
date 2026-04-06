const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const prisma = new PrismaClient();
const uuid = require("uuid");
const jwt = require("jsonwebtoken");
const {auth, adminCheck} = require("./auth");
const { sysGlobals } = require("./sysglobals");
const { jobStatus, jobHasActiveNeg } = require("./jobutils");
const router = Router();
const multer = require("multer");
const fs = require("fs");

function parseJobTime(value) {
    const dt = new Date(value);
    return isNaN(dt.getTime()) ? null : dt;
}

function toJobPayload(job) {
    return {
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
        worker: job.worker ? {
            id: job.worker.accountId,
            first_name: job.worker.firstName,
            last_name: job.worker.lastName
        } : null,
        note: job.note,
        salary_min: job.minSalary,
        salary_max: job.maxSalary,
        start_time: job.startTime,
        end_time: job.endTime,
        updatedAt: job.updatedAt
    };
}

function canScheduleJob(startTime, endTime, now) {
    if (!startTime || !endTime) {
        return false;
    }
    if (endTime <= startTime || startTime <= now || endTime <= now) {
        return false;
    }
    const startGapMs = startTime.getTime() - now.getTime();
    const maxAheadMs = sysGlobals.jobStartWindow * 60 * 60 * 1000;
    const minNegotiationMs = sysGlobals.negotiationWindow * 1000;
    return startGapMs <= maxAheadMs && startGapMs >= minNegotiationMs;
}

/* AI CITATION Codex generated: helper added to support server-side sorting for the business jobs list endpoint. */
/*
 * This comparator converts each supported sort mode into a comparable value
 * so GET /businesses/me/jobs can return a stable, user-selected ordering
 * before pagination slices the result set.
 */
function compareBusinessJobListItems(leftJob, rightJob, sort, order) {
    const direction = order === "desc" ? -1 : 1;

    let leftValue;
    let rightValue;

    if (sort === "start_time") {
        leftValue = leftJob.start_time.getTime();
        rightValue = rightJob.start_time.getTime();
    } else if (sort === "end_time") {
        leftValue = leftJob.end_time.getTime();
        rightValue = rightJob.end_time.getTime();
    } else if (sort === "salary_min") {
        leftValue = leftJob.salary_min;
        rightValue = rightJob.salary_min;
    } else if (sort === "salary_max") {
        leftValue = leftJob.salary_max;
        rightValue = rightJob.salary_max;
    } else if (sort === "position_type") {
        leftValue = leftJob.position_type.name.toLowerCase();
        rightValue = rightJob.position_type.name.toLowerCase();
    } else if (sort === "status") {
        leftValue = leftJob.status;
        rightValue = rightJob.status;
    } else {
        leftValue = leftJob.updatedAt.getTime();
        rightValue = rightJob.updatedAt.getTime();
    }

    if (typeof leftValue === "string" && typeof rightValue === "string") {
        const stringComparison = leftValue.localeCompare(rightValue);
        if (stringComparison !== 0) {
            return stringComparison * direction;
        }
    } else if (leftValue !== rightValue) {
        return (leftValue - rightValue) * direction;
    }

    return (leftJob.id - rightJob.id) * direction;
}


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

        if (await prisma.account.findUnique({where: {email}})) {
            return res.status(409).json({message: "Account with this email already exists"});
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            res.status(400).json({message: "Incorrect email format"});
            return;
        }
        const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{8,20}$/;
        //if (!pwdRegex.test(password)) {
        //    res.status(400).json({message: "Password is missing one or more requirements."});
        //    return;
        //}
        const hashedPwd = await bcrypt.hash(password,8);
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
            if (!where.linkedAccount) {
                where.linkedAccount = {};
            }
            where.linkedAccount.activated = (activated === "true");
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
    .patch((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const jobId = parseInt(req.params.jobId);
        const {salary_min, salary_max, start_time, end_time, note} = req.body;
        const job = await prisma.job.findUnique({
            where: {id: jobId},
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });
        if (!job || job.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }
        if (jobStatus(job) !== "open") {
            return res.status(409).json({message: "Job is no longer open"});
        }
        if (await jobHasActiveNeg(jobId)) {
            return res.status(409).json({message: "There is an active negotiation"});
        }

        const updates = {};
        if (salary_min !== undefined) {
            if (isNaN(salary_min) || salary_min < 0) {
                return res.status(400).json({message: "Invalid salary_min"});
            }
            updates.minSalary = salary_min;
        }
        if (salary_max !== undefined) {
            if (isNaN(salary_max)) {
                return res.status(400).json({message: "Invalid salary_max"});
            }
            updates.maxSalary = salary_max;
        }
        if (note !== undefined) {
            if (typeof note !== "string") {
                return res.status(400).json({message: "Invalid note"});
            }
            updates.note = note;
        }

        const startTime = (start_time !== undefined) ? parseJobTime(start_time) : new Date(job.startTime);
        const endTime = (end_time !== undefined) ? parseJobTime(end_time) : new Date(job.endTime);
        if ((start_time !== undefined && !startTime) || (end_time !== undefined && !endTime)) {
            return res.status(400).json({message: "Invalid job times"});
        }

        const nextSalaryMin = (updates.minSalary !== undefined) ? updates.minSalary : job.minSalary;
        const nextSalaryMax = (updates.maxSalary !== undefined) ? updates.maxSalary : job.maxSalary;
        if (nextSalaryMax < nextSalaryMin) {
            return res.status(400).json({message: "Invalid salary"});
        }
        if (!canScheduleJob(startTime, endTime, new Date())) {
            return res.status(400).json({message: "Invalid job times"});
        }

        if (start_time !== undefined) {
            updates.startTime = startTime;
        }
        if (end_time !== undefined) {
            updates.endTime = endTime;
        }

        const updated = await prisma.job.update({
            where: {id: jobId},
            data: updates
        });
        const resp = {
            id: updated.id,
            updatedAt: updated.updatedAt
        };
        if (salary_min !== undefined) resp.salary_min = updated.minSalary;
        if (salary_max !== undefined) resp.salary_max = updated.maxSalary;
        if (start_time !== undefined) resp.start_time = updated.startTime;
        if (end_time !== undefined) resp.end_time = updated.endTime;
        if (note !== undefined) resp.note = updated.note;
        res.status(200).json(resp);
    })
    .delete((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const jobId = parseInt(req.params.jobId);
        const job = await prisma.job.findUnique({where: {id: jobId}});
        if (!job || job.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }
        const status = jobStatus(job);
        if (!["open", "expired"].includes(status)) {
            return res.status(409).json({message: "You are only allowed to delete open/expired jobs"});
        }
        if (await jobHasActiveNeg(jobId)) {
            return res.status(409).json({message: "There is an active negotiation"});
        }
        await prisma.job.delete({where: {id: jobId}});
        res.status(204).end();
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me/jobs")
    .post(auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const {position_type_id, salary_min, salary_max, start_time, end_time, note} = req.body;
        if (position_type_id === undefined || salary_min === undefined || salary_max === undefined
            || start_time === undefined || end_time === undefined) {
            return res.status(400).json({message: "Missing params"});
        }
        if (!Number.isInteger(position_type_id) || isNaN(salary_min)
            || isNaN(salary_max) || (note !== undefined && typeof note !== "string")) {
            return res.status(400).json({message: "Invalid payload"});
        }
        if (salary_min < 0 || salary_max < salary_min) {
            return res.status(400).json({message: "Invalid salary"});
        }
        const business = await prisma.business.findUnique({where: {accountId: req.user.id}});
        if (!business || !business.verified) {
            return res.status(403).json({message: "business not verified"});
        }
        if (!await prisma.positionType.findUnique({where: {id: position_type_id}})) {
            return res.status(404).json({message: "Position type not found"});
        }
        const startTime = parseJobTime(start_time);
        const endTime = parseJobTime(end_time);
        if (!canScheduleJob(startTime, endTime, new Date())) {
            return res.status(400).json({message: "Invalid job times"});
        }

        const created = await prisma.job.create({
            data: {
                businessId: req.user.id,
                positionTypeId: position_type_id,
                minSalary: salary_min,
                maxSalary: salary_max,
                startTime,
                endTime,
                note: note || ""
            },
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });
        res.status(201).json(toJobPayload(created));
    })
    .get(auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const {position_type_id, salary_min, salary_max, start_time, end_time, status, sort, order, page, limit} = req.query;
        const nPage = parseInt(page) || 1;
        const nLim = parseInt(limit) || 10;
        const skip = (nPage - 1) * nLim;
        let posTypeId;
        if (position_type_id !== undefined) {
            posTypeId = parseInt(position_type_id);
            if (isNaN(posTypeId)) {
                return res.status(400).json({message: "Invalid position_type_id"});
            }
        }
        let salaryMin;
        if (salary_min !== undefined) {
            salaryMin = Number(salary_min);
            if (isNaN(salaryMin)) {
                return res.status(400).json({message: "Invalid salary_min"});
            }
        }
        let salaryMax;
        if (salary_max !== undefined) {
            salaryMax = Number(salary_max);
            if (isNaN(salaryMax)) {
                return res.status(400).json({message: "Invalid salary_max"});
            }
        }
        let startTime;
        if (start_time !== undefined) {
            startTime = parseJobTime(start_time);
            if (!startTime) {
                return res.status(400).json({message: "Invalid start_time"});
            }
        }
        let endTime;
        if (end_time !== undefined) {
            endTime = parseJobTime(end_time);
            if (!endTime) {
                return res.status(400).json({message: "Invalid end_time"});
            }
        }

        let statuses = ["open", "expired", "filled", "canceled", "completed"];
        if (status !== undefined) {
            if (Array.isArray(status)) {
                statuses = status;
            } else {
                statuses = [];
                const rawStatuses = String(status).split(",");
                for (const s of rawStatuses) {
                    const curr = s.trim();
                    if (curr) {
                        statuses.push(curr);
                    }
                }
            }
        }
        /* AI CITATION Codex generated: request validation added for the new business job list sorting options. */
        /* This guard rejects unsupported sort keys early so the endpoint keeps a small, explicit sorting contract. */
        if (sort !== undefined
            && sort !== "updated_at"
            && sort !== "start_time"
            && sort !== "end_time"
            && sort !== "salary_min"
            && sort !== "salary_max"
            && sort !== "position_type"
            && sort !== "status") {
            return res.status(400).json({message: "Invalid sort"});
        }
        for (const s of statuses) {
            if (s !== "open"
                && s !== "expired"
                && s !== "filled"
                && s !== "canceled"
                && s !== "completed") {
                return res.status(400).json({message: "Invalid status"});
            }
        }


        const where = {
            businessId: req.user.id
        };
        if (posTypeId !== undefined) {
            where.positionTypeId = posTypeId;
        }
        if (salaryMin !== undefined) {
            where.minSalary = {gte: salaryMin};
        }
        if (salaryMax !== undefined) {
            where.maxSalary = {gte: salaryMax};
        }
        if (startTime) {
            where.startTime = {gte: startTime};
        }
        if (endTime) {
            where.endTime = {lte: endTime};
        }

        const rows = await prisma.job.findMany({
            where,
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });
        const filtered = rows
            .map(job => ({
                id: job.id,
                status: jobStatus(job),
                position_type: {
                    id: job.positionType.id,
                    name: job.positionType.name
                },
                business_id: job.businessId,
                worker: job.worker ? {
                    id: job.worker.accountId,
                    first_name: job.worker.firstName,
                    last_name: job.worker.lastName
                } : null,
                salary_min: job.minSalary,
                salary_max: job.maxSalary,
                start_time: job.startTime,
                end_time: job.endTime,
                updatedAt: job.updatedAt
            }))
            /* AI CITATION Codex generated: derived-status filtering added so business job list status filters apply to the computed job state. */
            /* We filter after mapping because `jobStatus(job)` is the canonical source for open/expired/filled/canceled/completed in this codebase. */
            .filter(job => statuses.includes(job.status));

        /* AI CITATION Codex generated: sorting applied after status derivation and before pagination for consistent list ordering. */
        /* Doing the sort here ensures each page is sliced from the correctly ordered full result set instead of sorting only within one page. */
        if (sort !== undefined) {
            filtered.sort((leftJob, rightJob) =>
                compareBusinessJobListItems(leftJob, rightJob, sort, order)
            );
        }

        res.status(200).json({
            count: filtered.length,
            results: filtered.slice(skip, skip + nLim)
        });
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
        // tests expects owner name?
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
