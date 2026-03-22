const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const router = Router();
const {auth, userCheck} = require("./auth");
const {isUserDiscoverable} = require("./jobutils");
const { sysGlobals } = require("./sysglobals");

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
        if (! await isUserDiscoverable(ce.userId, ce.linkedJob)) {
            return res.status(403).json({message: "User not available"});
        }
        if (["filled","canceled","completed","expired"].includes(ce.linkedJob.status)) {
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

    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me")
    .get(auth, userCheck, async (req, res) => {
        // no payload

    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });
module.exports = router;
