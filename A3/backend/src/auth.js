const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const { sysGlobals } = require("./sysglobals");
const prisma = new PrismaClient();
const router = Router();
const uuid = require("uuid");

const mp = new Map();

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
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/resets")
    .post(async (req, res) => {
        const now = Date.now();
        const email = req.body.email;
        if (!email) {
            return res.status(400).json({message: "Please provide an email"});
        }
        const e = await prisma.account.findUnique({where: {email}});
        if (!e) {
            return res.status(404).json({message: "Email not found"});
        }
        if (mp.has(req.ip) && now - mp.get(req.ip) < sysGlobals.resetCooldown*1000) {
            return res.status(429).json({message: "Too many requests"});
        }
        const newDate = new Date(now + 7*24*60*60*1000);
        const newToken = uuid.v4();
        mp.set(req.ip, now);
        await prisma.account.update({
            where: {email},
            data: {resetToken: newToken, expiresAt: newDate}
        });
        res.status(202).json({
            expiresAt: newDate.toISOString(),
            resetToken: newToken
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/resets/:resetToken")
    .post(async (req, res) => {
        const now = Date.now();
        const {email, password} = req.body;
        const givenToken = req.params.resetToken;

        if (!email) {
            return res.status(400).json({message: "Bad request"});
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(401).json({message: "Incorrect email format"});
        }
        // invalid reset token
        if (!givenToken) {
            return res.status(401).json({message: "Reset token invalid"});
        }
        // email does not match reset token
        const e = await prisma.account.findUnique({where: {email}});
        if (!e || e.resetToken !== givenToken) {
            return res.status(401).json({message: "Reset token does not match"});
        }
        if (new Date(e.expiresAt) < new Date()) {
            return res.status(410).json({message: "token expired"});
        }
        const ud = {resetToken: null, activated: true};
        if (password) {
            const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{8,20}$/;
            //if (!pwdRegex.test(password)) {
            //    res.status(400).json({message: "Password is missing one or more requirements."});
            //    return;
            //}
            ud.password = await bcrypt.hash(password, 8);
        }
        await prisma.account.update({
            data: ud,
            where: {id: e.id},
        });
        res.status(200).json({activated: true});

    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });


module.exports = {router, auth, adminCheck, userCheck};