const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const router = Router();
const {auth, userCheck} = require("./auth");
const { sysGlobals } = require("./sysglobals");
const {attach_sockets, _io} = require("./socket");
const { jobStatus } = require("./jobutils");

function isMissingNegotiationMessageTable(error) {
    return error?.code === "P2021" && error?.meta?.modelName === "NegotiationMessage";
}

router.route("/")
    .post(auth, userCheck, async (req, res) => {
        const now = new Date();
        const {interest_id} = req.body;
        if (!interest_id) {
            res.status(400).json({message: "Request missing interest id."});
            return;
        }
        const numId = parseInt(interest_id);
        if (isNaN(numId)) {
            res.status(400).json({message: "Pass in an integer for numId"});
            return;
        }
        const ce = await prisma.interest.findUnique({where: {id: numId},include: {linkedJob: true, linkedUser: true}});
        if (!ce) {
            return res.status(404).json({message: "Interest DNE"});
        }
        if (! (ce.userId === req.user.id || ce.linkedJob.businessId === req.user.id)) {
            return res.status(404).json({message: "job not found for u"});
        }
        if (!ce.candidateInterested || !ce.businessInterested) {
            return res.status(403).json({message: "No mutual interest"});
        }
        /* AI CITATION Codex generated: negotiation creation now uses the same derived job-status rules as the rest of the app. */
        /* This keeps the start-negotiation API aligned with list/detail screens so jobs that are already effectively expired cannot still open a new negotiation. */
        const currentJobStatus = jobStatus(ce.linkedJob, now);
        if (currentJobStatus !== "open") {
            return res.status(409).json({message: "Job not available"});
        }
        const ng = await prisma.negotiation.findFirst({
            where: {
                status: "active",
                OR: [
                    {job: {businessId: ce.linkedJob.businessId}},
                    {interest: {userId: ce.userId}}
                ],
            },
            include :{
                interest: {include: {linkedUser: true}},
                job: {include: {linkedBusiness :true, positionType: true}}
            }
        });
        // alr existing negotiation query.
        if (ng) {
            if (numId !== ng.interestId) {
                return res.status(409).json({message: "Negotiation alr active"});
            }
            return res.status(200).json({
                id: ng.id,
                status: ng.status,
                createdAt: ng.createdAt,
                updatedAt: ng.updatedAt,
                expiresAt: ng.expiresAt,
                job: {
                    id: ng.job.id,
                    status: ng.job.status,
                    position_type: {
                        id: ng.job.positionType.id, name: ng.job.positionType.name
                    },
                    business: {
                        id: ng.job.linkedBusiness.accountId, business_name: ng.job.linkedBusiness.name},
                    salary_min: ng.job.minSalary,
                    salary_max: ng.job.maxSalary,
                    start_time: ng.job.startTime,
                    end_time :ng.job.endTime
                    },
                user: {
                    id: ng.interest.linkedUser.accountId,
                    first_name: ng.interest.linkedUser.firstName,
                    last_name :ng.interest.linkedUser.lastName
                },
                decisions: {
                    candidate: ng.candidateDecision,
                    business: ng.businessDecision
                }
            });
        }
        // negotiaton call
        const io = _io();
        const expiresAt = new Date(now.getTime() + sysGlobals.negotiationWindow * 1000);
        const curr = await prisma.negotiation.create({
            data: {
                expiresAt,
                interestId: numId,
                jobId: ce.linkedJob.id,
            },
            include: {
                interest: {include: {linkedUser: true}},
                job: {include: { linkedBusiness:true, positionType: true}}
            }
        });
        if (io) {
            let candidateSockets = await io.in(`account:${ce.userId}`).fetchSockets();
            for (let c of candidateSockets) {
                c.join(`negotiation:${curr.id}`);
            }
            let businessSocks = await io.in(`account:${ce.linkedJob.businessId}`).fetchSockets();
            for (let b of businessSocks) {
                b.join(`negotiation:${curr.id}`);
            }
            io.to(`account:${ce.userId}`).emit("negotiation:started", {negotiation_id: curr.id});
            io.to(`account:${ce.linkedJob.businessId}`).emit("negotiation:started", {negotiation_id: curr.id});
        }
        return res.status(201).json({
            id: curr.id,
            status: curr.status,
            createdAt: curr.createdAt,
            updatedAt: curr.updatedAt,
            expiresAt: curr.expiresAt,
            job: {
                id: curr.job.id,
                status: curr.job.status,
                position_type: {
                    id: curr.job.positionType.id, name: curr.job.positionType.name
                },
                business: {
                    id: curr.job.linkedBusiness.accountId, business_name: curr.job.linkedBusiness.name},
                salary_min: curr.job.minSalary,
                salary_max: curr.job.maxSalary,
                start_time: curr.job.startTime,
                end_time :curr.job.endTime
                },
            user: {
                id: curr.interest.linkedUser.accountId,
                first_name: curr.interest.linkedUser.firstName,
                last_name :curr.interest.linkedUser.lastName
            },
            decisions: {
                candidate: curr.candidateDecision,
                business: curr.businessDecision
            }
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me/decision")
    .patch(auth, userCheck, async (req, res) => {
        const now = new Date();
        const {decision, negotiation_id} = req.body;
        if (!negotiation_id) {
            res.status(400).json({message: "Request missing interest id."});
            return;
        }
        const numId = parseInt(negotiation_id);
        if (isNaN(numId)) {
            res.status(400).json({message: "Pass in an integer for numId"});
            return;
        }
        if (!decision) {
            return res.status(400).json({message: "Missing decision param in body"});
        }
        if (decision !== "accept" && decision !== "decline") {
            return res.status(400).json({message: "Invalid decision param"});
        }
        // 404 for NO negotiations found
        // 409 if nego id doesnt match current users nego id,
        // or negotiation for nego id isnt in a state where u can make a decision
        const ng = await prisma.negotiation.findUnique({
            where: {id: numId},
            include: {
                interest: { include: {linkedUser:true}},
                job: {include: {linkedBusiness: true, positionType:true}}
            }
        });
        if (!ng) {
            return res.status(404).json({message: "Negotiation does not exist"});
        }
        if (! ((ng.interest.userId === req.user.id) || (ng.job.businessId === req.user.id))) {
            return res.status(404).json({message: "negotiation does not exist"});
        }
        if (ng.status !== "active") {
            return res.status(409).json({message: "Negotiation not in a state to make a decision"});
        }
        // left
        if (ng.expiresAt < now) {
            return res.status(409).json({message: "Negotiation expired"});
        }
        let userRegular = (req.user.id === ng.interest.userId);
        let theirDecision = userRegular ? ng.businessDecision : ng.candidateDecision;
        let _ddict = {status: "active"};
        if (userRegular) {
            _ddict.candidateDecision = decision;
        } else {
            _ddict.businessDecision = decision;
        }

        if (decision === "decline" || theirDecision === "decline"){
            _ddict.status = "failed";
            await prisma.interest.update({
                data: {businessInterested: null, candidateInterested: null},
                where: {id:ng.interestId},
            });
        } 
        if (decision === "accept" && theirDecision === "accept") {
            _ddict.status = "success";
            await prisma.job.update({
                data: {status: "filled", workerId: ng.interest.userId},
                where: {id: ng.jobId}
            });
        }
        if (["success","failed"].includes(_ddict.status)) {
            await prisma.user.update({
                data: {lastSeen: new Date()},
                where: {accountId: ng.interest.userId}
            })
        }
        const ud = await prisma.negotiation.update({
            data: _ddict,
            where: {id: numId},
            include: {
                interest: {include: { linkedUser: true}},
                job: {include: {linkedBusiness: true, positionType: true}}
            }
        });
        return res.status(200).json({
            id: ud.id,
            status: ud.status,
            createdAt: ud.createdAt,
            expiresAt: ud.expiresAt,
            updatedAt: ud.updatedAt,
            decisions: {
                candidate: ud.candidateDecision,
                business: ud.businessDecision
            }
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

// AI CITATION: This endpoint was written by Claude Opus 4.6
router.route("/me/messages")
    .get(auth, userCheck, async (req, res) => {
        try {
            const ng = await prisma.negotiation.findFirst({
                where: {
                    OR: [
                        {interest: {userId: req.user.id}},
                        {job: {businessId: req.user.id}}
                    ]
                },
                orderBy: {createdAt: "desc"},
                include: {interest: true, job: true}
            });
            if (!ng) {
                return res.status(404).json({message: "No negotiation found"});
            }
            if (ng.interest.userId !== req.user.id && ng.job.businessId !== req.user.id) {
                return res.status(403).json({message: "Forbidden"});
            }
            const messages = await prisma.negotiationMessage.findMany({
                where: {negotiationId: ng.id},
                orderBy: {createdAt: "asc"}
            });
            return res.status(200).json({
                negotiation_id: ng.id,
                messages: messages.map(m => ({
                    negotiation_id: ng.id,
                    sender: {role: m.senderRole, id: m.senderId},
                    text: m.text,
                    createdAt: m.createdAt.toISOString()
                }))
            });
        } catch (error) {
            /* AI CITATION Codex generated: negotiation history lookup now degrades safely when an older SQLite database is missing the chat table. */
            /* This prevents a negotiation page visit from crashing the backend while still allowing the active negotiation to render without prior messages. */
            if (isMissingNegotiationMessageTable(error)) {
                return res.status(200).json({
                    negotiation_id: null,
                    messages: []
                });
            }
            return res.status(500).json({message: "Failed to load negotiation messages"});
        }
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me")
    .get(auth, userCheck, async (req, res) => {
        // no payload
        const ng = await prisma.negotiation.findFirst({
            where: {
                status: "active",
                OR: [
                    {interest: {userId: req.user.id}},
                    {job:{businessId: req.user.id}}
                ]
            },
            include :{
                interest: {include: {linkedUser: true}},
                job: {include: {linkedBusiness :true, positionType: true}}
            }
        });
        if (!ng) {
            return res.status(404).json({message: "user not in an active negotiation"});
        }
        return res.status(200).json({
            id: ng.id,
            status: ng.status,
            createdAt: ng.createdAt,
            updatedAt: ng.updatedAt,
            expiresAt: ng.expiresAt,
            job: {
                id: ng.job.id,
                status: ng.job.status,
                position_type: {
                    id: ng.job.positionType.id, name: ng.job.positionType.name
                },
                business: {
                    id: ng.job.linkedBusiness.accountId, business_name: ng.job.linkedBusiness.name},
                salary_min: ng.job.minSalary,
                salary_max: ng.job.maxSalary,
                start_time: ng.job.startTime,
                end_time :ng.job.endTime
                },
            user: {
                id: ng.interest.linkedUser.accountId,
                first_name: ng.interest.linkedUser.firstName,
                last_name :ng.interest.linkedUser.lastName
            },
            decisions: {
                candidate: ng.candidateDecision,
                business: ng.businessDecision
            }
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });
module.exports = router;
