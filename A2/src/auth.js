const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const router = Router();

const auth = async (req, res, next) => {
    const token = req.headers["authorization"]?.split(" ")[1];
    if (!token) {
        res.status(401).json({message:"Unauthorized"});
        return;
    }
    try {
        req.user = jwt.verify(token,process.env.JWT_SECRET);
        next();
    } catch (error) {
        res.status(401).json({message:"Unauthorized"});
    }
};
const userCheck = async (req, res, next) => {
    // this is bad but im too lazy
    if (req.user.role === "administrator") {
        res.status(404).json({message: "User is neither the business nor the candidate."});
        return;
    }
    next();
}
const adminCheck = async (req, res, next) => {
    // already signed with role. NO DB CALL NEEded.
    if (req.user.role !== "administrator") {
        res.status(403).json({message: "Not allowed. User is not an admin"});
        return;
    }
    next();
};
router.route("/tokens")
    .post(async (req, res) => {
    const {email, password} = req.body;
    if (!email || !password) {
        res.status(400).json({message: "Please pass in email and password"});
        return;
    }
    const grabbedUser = await prisma.account.findUnique({where: { email: email}});
    if (!grabbedUser) {
        res.status(401).json({message:"email and password combination are invalid"});
        return;
    }
    const pwdMatch = await bcrypt.compare(password, grabbedUser.password);
    if (!pwdMatch) {
        res.status(401).json({message:"email and password combination are invalid"});
        return;
    }
    if (!grabbedUser.activated) {
        res.status(403).json({message: "account is not activated"});
        return;
    }
    const expiresAt = new Date(Date.now() + 1000*60*60*24*7);
    const jwttoken = jwt.sign(
        {id: grabbedUser.id, role: grabbedUser.role},
        process.env.JWT_SECRET,
        { expiresIn: "7d"}
    )
    res.status(200).json({token: jwttoken, expiresAt: expiresAt});
}).all((req, res) => {
    res.status(405).json({message: "Method Not Allowed"});
});

module.exports = {router, auth, adminCheck, userCheck};