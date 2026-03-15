const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const router = Router();
const {auth, userCheck} = require("./auth");

router.route("/")
    .post(auth, userCheck, async (req, res) => {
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
        const findUser = await prisma.account.findUnique({where: {id: req.user.id}});
        if (!findUser.available) {
            res.status(403).json({message: "User is not discoverable"});
            return;
        }
        // interest not mutual check
        const grabbedInterest = await prisma.interest.findUnique({where: {id: interest_id}});
        if (!grabbedInterest) {
            res.status(400).json({message: "Interest object does not exist"});
            return;
        }



    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/me")
    .get(auth, userCheck, async (req, res) => {

    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });
module.exports = router;
