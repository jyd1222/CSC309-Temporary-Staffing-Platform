const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const router = Router();
const {auth, userCheck, adminCheck} = require("./auth");

router.route("")
    .get(auth, async (req, res) => {
        const {keyword, name, hidden, num_qualified, page, limit} = req.query;
        const pNum = parseInt(page) || 1;
        const pLimit = parseInt(limit) || 10;
        const skip = (pNum - 1) * pLimit;
        const isAdmin = req.user.role === "administrator";
        const where = {}
        if (keyword) {
            where.OR = [
                {name : {contains : keyword}},
                {description: {contains: keyword}}
            ];
        }
        if (!isAdmin) { where.hidden = false; }
        else if (hidden !== undefined) {
            where.hidden = String(hidden).toLocaleLowerCase() === "true";
        }
        
        if (name !== undefined) { where.name = name;}
        const 
        
    })
    .post(auth, adminCheck, async (req, res) => {
        // new posting
        const {name, description, hidden} = req.body;
        if (!name || !description) {
            res.status(400).json({message: "Payload missing one or more required fields"});
            return;
        }
        const newPosition = await prisma.positionType.create({
            data: {
                name: name,
                description: description,
                hidden: String(hidden).toLowerCase() === "false" ? false : true
            }
        });
        res.status(201).json({
            id: newPosition.id,
            name: newPosition.name,
            description: newPosition.description,
            hidden: newPosition.hidden,
            num_qualified: 0
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });



router.route("/:positionTypeId")
    .patch(auth, adminCheck, async (req, res) => {

    })
    .delete(auth, adminCheck, async (req, res) => {

    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

module.exports = router;