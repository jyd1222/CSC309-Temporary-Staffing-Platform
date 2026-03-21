const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const {auth} = require("./auth");
const {
    jobStatus,
    distanceAndEta,
    isUserDiscoverable,
    hasApprovedQual
} = require("./jobutils");

const router = Router();

router.route("/")
    .get(auth, async (req, res) => { 
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "You are not a regular user"});
        }
        const now = new Date();
        const {lat, lon, position_type_id, business_id, sort, order, page, limit} = req.query; 
        const nPage = parseInt(page) || 1;
        const nLim = parseInt(limit) || 10;
        const skip = (nPage - 1) * nLim;
        let qLat;
        if (lat !== undefined) {
            qLat = Number(lat);
            if (isNaN(qLat)) {
                return res.status(400).json({message: "Invalid lat"});
            }
        }
        let qLon;
        if (lon !== undefined) {
            qLon = Number(lon);
            if (isNaN(qLon)) {
                return res.status(400).json({message: "Invalid lon"});
            }
        }
        let pId;
        if (position_type_id !== undefined) {
            pId = parseInt(position_type_id);
            if (isNaN(pId)) {
                return res.status(400).json({message: "Invalid position_id"});
            }
        }
        let bId;
        if (business_id !== undefined) {
            bId = parseInt(business_id);
            if (isNaN(bId)) {
                return res.status(400).json({message: "Invalid business_id"});
            }
        }

        if ((qLat === undefined) !== (qLon === undefined)) {
            return res.status(400).json({message: "lat and lon must be provided together"});
        }

        const currSort = sort || "start_time";
        const currOrder = (order === "desc") ? "desc" : "asc";
        const allowedSort = ["updatedAt", "start_time", "salary_min", "salary_max", "distance", "eta"];
        if (!allowedSort.includes(currSort)) {
            return res.status(400).json({message: "Invalid sort"});
        }
        if ((currSort === "distance" || currSort === "eta") && qLat === undefined) {
            return res.status(400).json({message: "lat and lon are required"});
        }

        const qList = await prisma.qualification.findMany({
            where: {
                userId: req.user.id,
                status: "approved"
            },
            select: {positionTypeId: true}
        });
        const approvedIds = qList.map(q => q.positionTypeId);
        if (approvedIds.length === 0) {
            return res.status(200).json({count: 0, results: []});
        }

        const where = {positionTypeId: {in: approvedIds}};
        if (pId !== undefined) {
            if (!approvedIds.includes(pId)) {
                return res.status(200).json({count: 0, results: []});
            }
            where.positionTypeId = pId;
        }
        if (bId !== undefined) {
            where.businessId = bId;
        }

        const lst = await prisma.job.findMany({
            where,
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });

        const results = [];
        for (const currJob of lst) {
            const status = jobStatus(currJob, now);
            if (status !== "open") {
                continue;
            }
            const row = {
                id: currJob.id,
                status: status,
                position_type: {
                    id: currJob.positionType.id,
                    name: currJob.positionType.name
                },
                business: {
                    id: currJob.linkedBusiness.accountId,
                    business_name: currJob.linkedBusiness.name
                },
                worker: currJob.worker ? {
                    id: currJob.worker.accountId,
                    first_name: currJob.worker.firstName,
                    last_name: currJob.worker.lastName
                } : null,
                salary_min: currJob.minSalary,
                salary_max: currJob.maxSalary,
                start_time: currJob.startTime,
                end_time: currJob.endTime,
                updatedAt: currJob.updatedAt
            };
            if (qLat !== undefined) {
                const dd = distanceAndEta(currJob, qLat, qLon);
                row.distance = dd.distance;
                row.eta = dd.eta;
            }
            results.push(row);
        }

        results.sort((a, b) => { 
            let av = a.start_time;
            let bv = b.start_time;

            if (currSort === "salary_min") {
                av = a.salary_min;
                bv = b.salary_min;
            } else if (currSort === "salary_max") {
                av = a.salary_max;
                bv = b.salary_max;
            } else if (currSort === "updatedAt") {
                av = a.updatedAt;
                bv = b.updatedAt;
            } else if (currSort === "distance") {
                av = a.distance;
                bv = b.distance;
            } else if (currSort === "eta") {
                av = a.eta;
                bv = b.eta;
            }

            if (currOrder === "asc") {
                if (av < bv) return -1;
                if (av > bv) return 1;
                return 0;
            }

            if (av < bv) return 1;
            if (av > bv) return -1;
            return 0;
        });


        res.status(200).json({
            count: results.length,
            results: results.slice(skip, skip + nLim)
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId")
    .get((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        let qLat;
        if (req.query.lat !== undefined) {
            qLat = Number(req.query.lat);
            if (isNaN(qLat)) {
                return res.status(400).json({message: "Invalid lat or lon"});
            }
        }
        let qLon;
        if (req.query.lon !== undefined) {
            qLon = Number(req.query.lon);
            if (isNaN(qLon)) {
                return res.status(400).json({message: "Invalid lat or lon"});
            }
        }
        if ((qLat === undefined) !== (qLon === undefined)) {
            return res.status(400).json({message: "lat and lon must be provided together"});
        }

        const currJob = await prisma.job.findUnique({
            where: {id: jobId},
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });
        if (!currJob) {
            return res.status(404).json({message: "Job not found"});
        }

        const status = jobStatus(currJob, now);
        if (req.user.role === "business") {
            if (qLat !== undefined) {
                return res.status(400).json({message: "Businesses cannot provide lat/lon"});
            }
            if (currJob.businessId !== req.user.id) {
                return res.status(404).json({message: "Job not found"});
            }
        } else if (req.user.role === "regular") {
            if (!await hasApprovedQual(req.user.id, currJob.positionTypeId)) {
                return res.status(403).json({message: "Forbidden"});
            }
            if (status !== "open" && currJob.workerId !== req.user.id) {
                return res.status(404).json({message: "Job not found"});
            }
        } else {
            return res.status(403).json({message: "Invalid role"});
        }

        const resp = {
            id: currJob.id,
            status: status,
            position_type: {
                id: currJob.positionType.id,
                name: currJob.positionType.name
            },
            business: {
                id: currJob.linkedBusiness.accountId,
                business_name: currJob.linkedBusiness.name
            },
            worker: currJob.worker ? {
                id: currJob.worker.accountId,
                first_name: currJob.worker.firstName,
                last_name: currJob.worker.lastName
            } : null,
            note: currJob.note,
            salary_min: currJob.minSalary,
            salary_max: currJob.maxSalary,
            start_time: currJob.startTime,
            end_time: currJob.endTime,
            updatedAt: currJob.updatedAt
        };
        if (req.user.role === "regular" && qLat !== undefined) {
            const dd = distanceAndEta(currJob, qLat, qLon);
            resp.distance = dd.distance;
            resp.eta = dd.eta;
        }
        res.status(200).json(resp);
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId/no-show")
    .patch((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const currJob = await prisma.job.findUnique({
            where: {id: jobId},
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });
        if (!currJob) {
            return res.status(404).json({message: "Job not found"});
        }
        if (currJob.businessId !== req.user.id) {
            return res.status(403).json({message: "Forbidden"});
        }
        const status = jobStatus(currJob, now);
        const start = new Date(currJob.startTime);
        const end = new Date(currJob.endTime);
        if (status !== "filled" || now < start || now >= end) {
            return res.status(409).json({message: "job not in available time or not filled yet"});
        }

        const updated = await prisma.$transaction(async (tx) => {
            const changed = await tx.job.update({
                where: {id: jobId},
                data: {status: "canceled"},
                include: {
                    positionType: true,
                    linkedBusiness: true,
                    worker: true
                }
            });
            if (currJob.workerId) {
                await tx.account.update({
                    where: {id: currJob.workerId},
                    data: {suspended: true}
                });
            }
            return changed;
        });

        res.status(200).json({
            id: updated.id,
            status: "canceled",
            position_type: {
                id: updated.positionType.id,
                name: updated.positionType.name
            },
            business: {
                id: updated.linkedBusiness.accountId,
                business_name: updated.linkedBusiness.name
            },
            worker: updated.worker ? {
                id: updated.worker.accountId,
                first_name: updated.worker.firstName,
                last_name: updated.worker.lastName
            } : null,
            salary_min: updated.minSalary,
            salary_max: updated.maxSalary,
            start_time: updated.startTime,
            end_time: updated.endTime,
            updatedAt: updated.updatedAt
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId/interested")
    .patch((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "You are not a regular user"});
        }
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const {interested} = req.body;
        if (typeof interested !== "boolean") {
            return res.status(400).json({message: "interested must be boolean"});
        }

        const currJob = await prisma.job.findUnique({where: {id: jobId}});
        if (!currJob) {
            return res.status(404).json({message: "Job not found"});
        }
        if (jobStatus(currJob, now) !== "open") {
            return res.status(409).json({message: "Job is no longer available"});
        }
        if (!await hasApprovedQual(req.user.id, currJob.positionTypeId)) {
            return res.status(403).json({message: "Forbidden"});
        }

        if (await prisma.negotiation.findFirst({
            where: {
                jobId,
                status: "active",
                expiresAt: {gt: now},
                interest: {
                    userId: req.user.id
                }
            }
        })) {
            return res.status(409).json({message: "user is currently in a negotiation for this job"});
        }

        let currInterest = await prisma.interest.findUnique({
            where: {
                jobId_userId: {
                    jobId,
                    userId: req.user.id
                }
            }
        });

        if (!interested) {
            if (!currInterest || currInterest.candidateInterested !== true) {
                return res.status(400).json({message: "No existing interest to withdraw"});
            }
            currInterest = await prisma.interest.update({
                where: {id: currInterest.id},
                data: {candidateInterested: null}
            });
        } else if (!currInterest) {
            currInterest = await prisma.interest.create({
                data: {
                    jobId,
                    userId: req.user.id,
                    candidateInterested: true
                }
            });
        } else {
            currInterest = await prisma.interest.update({
                where: {id: currInterest.id},
                data: {candidateInterested: true}
            });
        }

        if (interested) {
            await prisma.user.update({
                where: {accountId: req.user.id},
                data: {
                    available: true,
                    lastSeen: now
                }
            });
        }

        res.status(200).json({
            id: currInterest.id,
            job_id: currInterest.jobId,
            candidate: {
                id: currInterest.userId,
                interested: currInterest.candidateInterested
            },
            business: {
                id: currJob.businessId,
                interested: currInterest.businessInterested
            }
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId/candidates")
    .get((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const nPage = parseInt(req.query.page) || 1;
        const nLim = parseInt(req.query.limit) || 10;
        const skip = (nPage - 1) * nLim;

        const currJob = await prisma.job.findUnique({where: {id: jobId}});
        if (!currJob || currJob.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }

        const users = await prisma.user.findMany({
            include: {linkedAccount: true}
        });
        const interests = await prisma.interest.findMany({where: {jobId}});

        const lst = [];
        for (const currUser of users) {
            if (!await isUserDiscoverable(currUser.accountId, currJob, now)) {
                continue;
            }
            let currInterest = null;
            for (const it of interests) {
                if (it.userId === currUser.accountId) {
                    currInterest = it;
                    break;
                }
            }
            lst.push({
                id: currUser.accountId,
                first_name: currUser.firstName,
                last_name: currUser.lastName,
                invited: currInterest !== null && currInterest.businessInterested === true
            });
        }

        res.status(200).json({
            count: lst.length,
            results: lst.slice(skip, skip + nLim)
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId/candidates/:userId")
    .get((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId)) || isNaN(parseInt(req.params.userId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const userId = parseInt(req.params.userId);
        const currJob = await prisma.job.findUnique({
            where: {id: jobId},
            include: {
                positionType: true
            }
        });
        if (!currJob || currJob.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }

        const currUser = await prisma.user.findUnique({
            where: {accountId: userId},
            include: {
                linkedAccount: true
            }
        });
        if (!currUser) {
            return res.status(404).json({message: "User not found"});
        }

        const filledWorker = (currJob.workerId === userId) && (now.getTime() < new Date(currJob.endTime).getTime());
        if (!filledWorker && !await isUserDiscoverable(userId, currJob, now)) {
            return res.status(403).json({message: "Forbidden"});
        }

        const currQual = await prisma.qualification.findFirst({
            where: {
                userId,
                positionTypeId: currJob.positionTypeId,
                status: "approved"
            }
        });
        if (!currQual) {
            return res.status(403).json({message: "Forbidden"});
        }

        const resp = {
            user: {
                id: currUser.accountId,
                first_name: currUser.firstName,
                last_name: currUser.lastName,
                avatar: currUser.avatar,
                resume: currUser.resume,
                biography: currUser.biography,
                qualification: {
                    id: currQual.id,
                    position_type_id: currQual.positionTypeId,
                    document: currQual.document,
                    note: currQual.note,
                    updatedAt: currQual.updatedAt
                }
            },
            job: {
                id: currJob.id,
                status: jobStatus(currJob, now),
                position_type: {
                    id: currJob.positionType.id,
                    name: currJob.positionType.name,
                    description: currJob.positionType.description
                },
                start_time: currJob.startTime,
                end_time: currJob.endTime
            }
        };
        if (currJob.workerId === userId) {
            resp.user.email = currUser.linkedAccount.email;
            resp.user.phone_number = currUser.linkedAccount.phoneNumber;
        }
        res.status(200).json(resp);
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId/candidates/:userId/interested")
    .patch((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId)) || isNaN(parseInt(req.params.userId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const userId = parseInt(req.params.userId);
        const {interested} = req.body;
        if (typeof interested !== "boolean") {
            return res.status(400).json({message: "interested must be boolean"});
        }

        const currJob = await prisma.job.findUnique({where: {id: jobId}});
        if (!currJob || currJob.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }
        if (jobStatus(currJob, now) !== "open") {
            return res.status(409).json({message: "Job is not open"});
        }

        if (!await prisma.user.findUnique({where: {accountId: userId}})) {
            return res.status(404).json({message: "User not found"});
        }
        if (!await isUserDiscoverable(userId, currJob, now)) {
            return res.status(403).json({message: "Forbidden"});
        }

        let currInterest = await prisma.interest.findUnique({
            where: {
                jobId_userId: {
                    jobId,
                    userId
                }
            }
        });

        if (!interested) {
            if (!currInterest || currInterest.businessInterested !== true) {
                return res.status(400).json({message: "No existing invitation to withdraw"});
            }
            currInterest = await prisma.interest.update({
                where: {id: currInterest.id},
                data: {businessInterested: false}
            });
        } else if (!currInterest) {
            currInterest = await prisma.interest.create({
                data: {
                    jobId,
                    userId,
                    businessInterested: true
                }
            });
        } else {
            currInterest = await prisma.interest.update({
                where: {id: currInterest.id},
                data: {businessInterested: true}
            });
        }

        res.status(200).json({
            id: currInterest.id,
            job_id: currInterest.jobId,
            candidate: {
                id: currInterest.userId,
                interested: currInterest.candidateInterested
            },
            business: {
                id: req.user.id,
                interested: currInterest.businessInterested
            }
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId/interests")
    .get((req, res, next) => {
        if (isNaN(parseInt(req.params.jobId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const jobId = parseInt(req.params.jobId);
        const nPage = parseInt(req.query.page) || 1;
        const nLim = parseInt(req.query.limit) || 10;
        const skip = (nPage - 1) * nLim;

        const currJob = await prisma.job.findUnique({where: {id: jobId}});
        if (!currJob || currJob.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }

        const lst = await prisma.interest.findMany({
            where: {
                jobId,
                candidateInterested: true
            },
            include: {
                linkedUser: true
            }
        });

        const rows = lst.map(it => ({
            interest_id: it.id,
            mutual: it.candidateInterested === true && it.businessInterested === true,
            user: {
                id: it.linkedUser.accountId,
                first_name: it.linkedUser.firstName,
                last_name: it.linkedUser.lastName
            }
        }));

        res.status(200).json({
            count: rows.length,
            results: rows.slice(skip, skip + nLim)
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

module.exports = router;
