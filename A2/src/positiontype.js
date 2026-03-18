const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const jwt = require("jsonwebtoken");

const router = Router();
const {auth, userCheck, adminCheck} = require("./auth");

router.route("/")
    .get(async (req, res) => {
        const token = req.headers["authorization"]?.split(" ")[1];
        if (token) {
            try {
                req.user = jwt.verify(token,process.env.JWT_SECRET);
            } catch {}
        }
        const {keyword, name, hidden, num_qualified, page, limit} = req.query;
        const pNum = parseInt(page) || 1;
        const pLimit = parseInt(limit) || 10;
        const skip = (pNum - 1) * pLimit;

        const isAdmin = (req.user?.role === "administrator");
        const where = {}
        if (keyword) {
            where.OR = [
                {name : {contains : keyword}},
                {description: {contains: keyword}}
            ];
        }
        if (!isAdmin) { where.hidden=false;}
        if (hidden !== undefined && isAdmin) {
            where.hidden = (hidden === "true");
        }
        let orderBy = [{name: (name == "desc" ? "desc" : "asc")}];
        if (num_qualified !== undefined && isAdmin) {
            const qualified = await prisma.positionType.findMany({
                where,
                include: {qualifications: {where: {status: "approved"}}},
                orderBy
            });
            qualified.sort((x,y) => {
                let _x = x.qualifications.length;
                let _y = y.qualifications.length;
                if (_x===_y) {
                    return x.name.localeCompare(y.name);
                }
                return (_x-_y)*(num_qualified == "desc" ? -1 : 1);
            })
            let final = qualified.slice(skip, pLimit + skip);
            res.status(200).json({
                count: qualified.length,
                results: final.map(it => ({
                    id: it.id,
                    name: it.name,
                    description: it.description,
                    hidden: it.hidden,
                    num_qualified: it.qualifications.length
                }))
            });
            return;
        }
        const [count, lst] = await Promise.all([
            prisma.positionType.count({where}),
            prisma.positionType.findMany({
                where,
                skip,
                take: pLimit,
                include: {qualifications: {where: {status: "approved"}}},
                orderBy
            })
        ]);
        res.status(200).json({
            count,
            results: lst.map(it => {
                let zz = {
                    id: it.id,
                    name: it.name,
                    description: it.description
                };
                if (isAdmin) {
                    zz.hidden = it.hidden;
                    zz.num_qualified = it.qualifications.length;
                }
                return zz;
            })
        });
    })
    .post(auth, adminCheck, async (req, res) => {
        // new posting
        const {name, description, hidden} = req.body;
        if (name === undefined || description === undefined) {
            res.status(400).json({error: "Payload missing one or more required fields"});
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