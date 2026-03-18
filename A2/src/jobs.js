const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const {auth} = require("./auth");
const {
    getJobStatus,
    getDistanceAndEta,
    isUserDiscoverable,
    userHasApprovedQualification
} = require("./jobutils");

const router = Router();

function formatJob(job, now, includeNote = false) {
    const resp = {
        id: job.id,
        status: getJobStatus(job, now),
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
        salary_min: job.minSalary,
        salary_max: job.maxSalary,
        start_time: job.startTime,
        end_time: job.endTime,
        updatedAt: job.updatedAt
    };
    if (includeNote) {
        resp.note = job.note;
    }
    return resp;
}

function parseNum(value) {
    if (value === undefined) {
        return undefined;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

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
        const qLat = parseNum(lat);
        const qLon = parseNum(lon);
        const pId = (position_type_id !== undefined) ? parseInt(position_type_id) : undefined;
        const bId = (business_id !== undefined) ? parseInt(business_id) : undefined;
        if ((lat !== undefined && qLat === null) || (lon !== undefined && qLon === null)
            || (position_type_id !== undefined && isNaN(pId))
            || (business_id !== undefined && isNaN(bId))) {
            return res.status(400).json({message: "Invalid query"});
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

        const lst = await prisma.job.findMany({
            where: {
                positionTypeId: {in: approvedIds},
                ...(pId !== undefined ? {positionTypeId: pId} : {}),
                ...(bId !== undefined ? {businessId: bId} : {})
            },
            include: {
                positionType: true,
                linkedBusiness: true,
                worker: true
            }
        });

        const results = [];
        for (const currJob of lst) {
            const status = getJobStatus(currJob, now);
            if (status !== "open") {
                continue;
            }
            const row = formatJob(currJob, now);
            // only include travel info when the user passes a location
            if (qLat !== undefined) {
                const dd = getDistanceAndEta(currJob, qLat, qLon);
                row.distance = dd.distance;
                row.eta = dd.eta;
            }
            results.push(row);
        }

        results.sort((a, b) => {
            const av = a[currSort];
            const bv = b[currSort];
            if (av < bv) {
                return currOrder === "asc" ? -1 : 1;
            }
            if (av > bv) {
                return currOrder === "asc" ? 1 : -1;
            }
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

router.route("/:jobId(\\d+)")
    .get(auth, async (req, res) => {
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const qLat = parseNum(req.query.lat);
        const qLon = parseNum(req.query.lon);
        if ((req.query.lat !== undefined && qLat === null) || (req.query.lon !== undefined && qLon === null)) {
            return res.status(400).json({message: "Invalid lat/lon"});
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

        const status = getJobStatus(currJob, now);
        if (req.user.role === "business") {
            if (qLat !== undefined) {
                return res.status(400).json({message: "Businesses cannot provide lat/lon"});
            }
            if (currJob.businessId !== req.user.id) {
                return res.status(404).json({message: "Job not found"});
            }
        } else if (req.user.role === "regular") {
            const hasQualification = await userHasApprovedQualification(req.user.id, currJob.positionTypeId);
            if (!hasQualification) {
                return res.status(403).json({message: "Forbidden"});
            }
            // regular users only keep access after close if they are the worker
            if (status !== "open" && currJob.workerId !== req.user.id) {
                return res.status(404).json({message: "Job not found"});
            }
        } else {
            return res.status(403).json({message: "Invalid role"});
        }

        const resp = formatJob(currJob, now, true);
        if (req.user.role === "regular" && qLat !== undefined) {
            const dd = getDistanceAndEta(currJob, qLat, qLon);
            resp.distance = dd.distance;
            resp.eta = dd.eta;
        }
        res.status(200).json(resp);
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId(\\d+)/no-show")
    .patch(auth, async (req, res) => {
        if (req.user.role !== "business") {
            return res.status(403).json({message: "You are not a business"});
        }
        const now = new Date();
        const jobId = parseInt(req.params.jobId);
        const currJob = await prisma.job.findUnique({where: {id: jobId}});
        if (!currJob || currJob.businessId !== req.user.id) {
            return res.status(404).json({message: "Job not found"});
        }
        const status = getJobStatus(currJob, now);
        const startMs = new Date(currJob.startTime).getTime();
        const endMs = new Date(currJob.endTime).getTime();
        const nowMs = now.getTime();
        // only an in-progress filled job can be reported as a no-show
        if (status !== "filled" || nowMs < startMs || nowMs >= endMs) {
            return res.status(409).json({message: "No-show can only be reported during an active filled job"});
        }

        const updated = await prisma.$transaction(async (tx) => {
            const changed = await tx.job.update({
                where: {id: jobId},
                data: {status: "canceled"}
            });
            if (currJob.workerId) {
                // suspend the assigned worker together with the cancellation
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
            updatedAt: updated.updatedAt
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId(\\d+)/interested")
    .patch(auth, async (req, res) => {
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
        if (getJobStatus(currJob, now) !== "open") {
            return res.status(409).json({message: "Job is no longer available"});
        }
        const hasQualification = await userHasApprovedQualification(req.user.id, currJob.positionTypeId);
        if (!hasQualification) {
            return res.status(403).json({message: "Forbidden"});
        }

        const currNeg = await prisma.negotiation.findFirst({
            where: {
                jobId,
                status: "active",
                expiresAt: {gt: now},
                interest: {
                    userId: req.user.id
                }
            }
        });
        // do not allow changing interest while this user is negotiating the same job
        if (currNeg) {
            return res.status(409).json({message: "User is currently negotiating this job"});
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
            // refresh availability when the user actively shows interest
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

router.route("/:jobId(\\d+)/candidates")
    .get(auth, async (req, res) => {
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
        const interestMap = new Map();
        for (const it of interests) {
            interestMap.set(it.userId, it);
        }

        const lst = [];
        for (const currUser of users) {
            // candidate lists only show users who are discoverable right now
            if (!await isUserDiscoverable(currUser.accountId, currJob, now)) {
                continue;
            }
            const currInterest = interestMap.get(currUser.accountId);
            lst.push({
                id: currUser.accountId,
                first_name: currUser.firstName,
                last_name: currUser.lastName,
                invited: !!(currInterest && currInterest.businessInterested === true)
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

router.route("/:jobId(\\d+)/candidates/:userId(\\d+)")
    .get(auth, async (req, res) => {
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
                status: getJobStatus(currJob, now),
                position_type: {
                    id: currJob.positionType.id,
                    name: currJob.positionType.name,
                    description: currJob.positionType.description
                },
                start_time: currJob.startTime,
                end_time: currJob.endTime
            }
        };
        // once the user is the filled worker, the business can see contact info
        if (currJob.workerId === userId) {
            resp.user.email = currUser.linkedAccount.email;
            resp.user.phone_number = currUser.linkedAccount.phoneNumber;
        }
        res.status(200).json(resp);
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:jobId(\\d+)/candidates/:userId(\\d+)/interested")
    .patch(auth, async (req, res) => {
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
        if (getJobStatus(currJob, now) !== "open") {
            return res.status(409).json({message: "Job is not open"});
        }

        const currUser = await prisma.user.findUnique({where: {accountId: userId}});
        if (!currUser) {
            return res.status(404).json({message: "User not found"});
        }
        // only discoverable users can be invited into a job flow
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
                data: {businessInterested: null}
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

router.route("/:jobId(\\d+)/interests")
    .get(auth, async (req, res) => {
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
