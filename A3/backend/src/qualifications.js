const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const router = Router();
const {auth, adminCheck} = require("./auth");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { jobStatus } = require("./jobutils");

/* AI CITATION Codex completed: qualification routes now support regular-user listing in addition to the original admin review workflow. */
// the below method was modified and rewritten with OpenAI Codex
router.route("/")
    .get(auth, async (req, res) => {
        const {keyword, page, limit} = req.query;
        const nPage = parseInt(page) || 1;
        const nLim = parseInt(limit) || 10;
        const skip = (nPage-1)*nLim;
        if (req.user.role === "administrator") {
            /*
             * Administrators use this collection endpoint as a review queue, so
             * the list is intentionally restricted to qualifications that are
             * waiting on admin action.
             */
            const where = {
                status: { in: ["revised", "submitted"]}
            }
            if (keyword) {
                where.user = {
                    OR: [
                    {firstName:{contains:keyword}},
                    {lastName:{contains:keyword}},
                    {linkedAccount: {email:{contains:keyword}}},
                    {linkedAccount: {phoneNumber:{contains:keyword}}},
                    ]
                };
            }
            const [count, qList] = await Promise.all([
                prisma.qualification.count({where}),
                prisma.qualification.findMany({
                    where, 
                    take: nLim,
                    skip,
                    include: {
                        user: true,
                        positionType: true
                    }
                })
            ]);
            return res.status(200).json({
                count,
                results: qList.map(q=> ({
                    id: q.id,
                    status: q.status,
                    user: {
                        id: q.userId,
                        first_name: q.user.firstName,
                        last_name: q.user.lastName
                    },
                    position_type: {
                        id: q.positionType.id,
                        name: q.positionType.name
                    },
                    updatedAt: q.updatedAt
                }))
            });
        }

        if (req.user.role !== "regular") {
            return res.status(403).json({message: "Forbidden"});
        }

        /*
         * Regular users need a list endpoint for their own qualification
         * workspace. The frontend uses it to join visible position types with
         * the candidate's current request state, which is required for A3's
         * qualification management workflow.
         */
        const where = {
            userId: req.user.id
        };
        if (keyword) {
            where.positionType = {
                OR: [
                    {name: {contains: keyword}},
                    {description: {contains: keyword}}
                ]
            };
        }

        const [count, qList] = await Promise.all([
            prisma.qualification.count({where}),
            prisma.qualification.findMany({
                where,
                take: nLim,
                skip,
                include: {
                    positionType: true
                },
                orderBy: {
                    updatedAt: "desc"
                }
            })
        ]);

        return res.status(200).json({
            count,
            results: qList.map(q => ({
                id: q.id,
                status: q.status,
                note: q.note,
                document: q.document,
                position_type: {
                    id: q.positionType.id,
                    name: q.positionType.name,
                    description: q.positionType.description
                },
                updatedAt: q.updatedAt
            }))
        });
    })
    .post(auth, async (req, res) => {
        const {position_type_id, note} = req.body;
        if (position_type_id === undefined || isNaN(parseInt(position_type_id))) { 
            res.status(400).json({message: "Missing pos type id"});
            return;
        }
        // grab user
        if (req.user.role !== "regular") {
            res.status(403).json({message: "not a regular"});
            return;
        }
        //const currUser = await prisma.account.findUnique({where: {id: req.user.id}});
        const currPos = await prisma.positionType.findUnique({where: {id: position_type_id}});
        if (!currPos) {
            return res.status(404).json({message: "position DNE"});
        }
        if (currPos.hidden) {
            return res.status(404).json({message: "position hidden"});
        }
        if (await prisma.qualification.findFirst({
            where: {
                userId: req.user.id, positionTypeId: position_type_id
            }
        })) {
            return res.status(409).json({message: "Qualification already exists"});
        }

        const newQual = await prisma.qualification.create({
            data: {
                note: note || "",
                positionTypeId: position_type_id,
                userId: req.user.id,
            },
            include: { user: true, positionType: true}
        });

        res.status(201).json({
            id: newQual.id,
            status: newQual.status,
            note: newQual.note,
            document: newQual.document,
            user: {
                id: newQual.userId,
                first_name: newQual.user.firstName,
                last_name: newQual.user.lastName
            },
            position_type: {
                id: newQual.positionType.id,
                name: newQual.positionType.name
            },
            updatedAt: newQual.updatedAt
        })
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/:qualificationId")
    .get((req, res, next) => {
        if (isNaN(parseInt(req.params.qualificationId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        const qualificationId = parseInt(req.params.qualificationId);
        const q = await prisma.qualification.findUnique({
            where: { id: qualificationId },
            include: {
                user: {
                    include: {linkedAccount: true}
                },
                positionType: true
            }
        });
        if (!q) {
            return res.status(404).json({message: "qualification DNE"});
        }
        const resp = {
            id: q.id,
            document: q.document,
            note: q.note,
            position_type: {
                id: q.positionTypeId,
                name: q.positionType.name,
                description: q.positionType.description
            },
            updatedAt: q.updatedAt,
            user: {
                id: q.userId,
                first_name: q.user.firstName,
                last_name: q.user.lastName,
                role: q.user.linkedAccount.role,
                avatar: q.user.avatar,
                resume: q.user.resume,
                biography: q.user.biography
            },
        }
        if (req.user.role === "business") {
            if (q.status !== "approved") {
                return res.status(403).json({message: "Not allowed"});
            }
            const align = await prisma.interest.findMany({
                where: {
                    userId: q.userId,
                    candidateInterested: true,
                    linkedJob: {
                        businessId: req.user.id,
                        positionTypeId: q.positionTypeId
                    }
                },
                include: {linkedJob: true}
            });
            // use derived job state so expiring jobs stop exposing qualifications
            let activeMatch = false;
            for (const interest of align) {
                if (jobStatus(interest.linkedJob) === "open") {
                    activeMatch = true;
                    break;
                }
            }
            if (!activeMatch) {
                return res.status(403).json({message: "Not aligned"});
            }
        } else if (req.user.role === "regular") {
            if (req.user.id !== q.userId) {
                return res.status(404).json({message: "Qualification isnt your own"});
            }
        }
        if (req.user.role !== "business") {
            resp.user.email = q.user.linkedAccount.email;
            resp.user.phone_number = q.user.linkedAccount.phoneNumber;
            resp.user.postal_address = q.user.linkedAccount.postalAddress;
            resp.user.birthday = q.user.birthday;
            resp.user.activated = q.user.linkedAccount.activated;
            resp.user.suspended = q.user.linkedAccount.suspended;
            resp.user.createdAt = q.user.linkedAccount.createdAt
            resp.status = q.status
        }
        res.status(200).json(resp);
    })
    .patch((req, res, next) => {
        if (isNaN(parseInt(req.params.qualificationId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, async (req, res) => {
        const qualificationId = parseInt(req.params.qualificationId);
        if (req.user.role === "business") {
            return res.status(403).json({message: "Businesses cant patch qualifications"});
        }
        const {status, note} = req.body;
        const q = await prisma.qualification.findUnique({
            where: {id: qualificationId},
            include: {user: true, positionType: true}
        });
        if (!q) {
            return res.status(404).json({message: "Qualification DNE"});
        }

        if (req.user.role === "administrator") {
            // submitted or revised to approved or rejected
            if (status && !["submitted", "revised"].includes(q.status)) {
                return res.status(403).json({message: "Current status not allowed to change"});
            }
            if (status && !["approved", "rejected"].includes(status)) {
                return res.status(403).json({message: "Invalid status change attempted"});
            }
        }
        else if (req.user.role === "regular") {
            if (q.userId !== req.user.id) {
                return res.status(403).json({message: "You dont have update rights"});
            }
            if (status && !["revised","submitted"].includes(status)) {
                return res.status(403).json({message: "Wrong value. Only submitted or revised accepted"});
            }
            if (q.status !== "created" && status == "submitted") {
                return res.status(403).json({message: "Invalid state transition broski"});
            }
            if (!["rejected","approved"].includes(q.status) && status ==="revised") {
                return res.status(403).json({message: "Invalid state transition broski"});
            }
            // created to submitted
            // approved or rejected to revised
        }
        const updict = {}
        if (status) {
            updict.status = status;
        }
        if (note !== undefined) {
            updict.note = note;
        }
        const ud = await prisma.qualification.update({
            data: updict,
            where: {id: qualificationId},
            include: {user: true, positionType: true}
        });
        res.status(200).json({
            id: ud.id,
            status: ud.status,
            document: ud.document,
            note: ud.note,
            user: {
                id: ud.userId,
                first_name: ud.user.firstName,
                last_name: ud.user.lastName
            },
            position_type: {
                id: ud.positionTypeId,
                name: ud.positionType.name
            },
            updatedAt: ud.updatedAt
        })
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, _) => {
        if (file.mimetype === "application/pdf") {
            _(null, true);
        } else { _(new Error("sub to my onlyPDFs"), false);}

    }
});
router.route("/:qualificationId/document")
    .put((req, res, next) => {
        if (isNaN(parseInt(req.params.qualificationId))) {
            return res.status(404).json({message: "Not Found."});
        }
        next();
    }, auth, (req, res, next) => {
        upload.single("file")(req, res, (e) => {
            if (e) {
                return res.status(400).json({message: "Invalid file format"});
            }
            next();
        });
    }, async (req, res) => {
        if (req.user.role !== "regular") {
            return res.status(403).json({message: "You cannot upload qual documentation"});
        }
        const qualId = parseInt(req.params.qualificationId);
        if (!req.file) {
            return res.status(400).json({message: "No file given"});
        }
        // file size checks? kekw
        const q = await prisma.qualification.findUnique({where: {id: qualId}});
        if (!q) {
            return res.status(404).json({message: "Qualification DNE"});
        }
        if (req.user.id !== q.userId) {
            return res.status(403).json({message: "ts is not your qualification bro"});
        }
        // file upload TBD multer
        const destDir = `uploads/users/${req.user.id}/position_type/${q.positionTypeId}`;
        fs.mkdirSync(destDir, {recursive: true});
        fs.writeFileSync(`${destDir}/document.pdf`, req.file.buffer);
        // 400: if the request is not valid multipart form data,
        // the file is missing, or the file type or size is invalid.
        await prisma.qualification.update({
            where: {id: qualId},
            data: { document: `/${destDir}/document.pdf`}
        });
        res.status(200).json({
            document: `/${destDir}/document.pdf`
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

module.exports = router;
