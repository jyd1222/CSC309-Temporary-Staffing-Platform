const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const router = Router();
const {auth, adminCheck} = require("./auth");
const { route } = require("./user");

let sysGlobals = {
    availabilityTimeout: 300,
    jobStartWindow: 168,
    negotiationWindow: 900,
    resetCooldown: 60
}

router.route("/reset-cooldown")
    .patch(auth, adminCheck, async (req, res) => {
        const {reset_cooldown} = req.body;
        const newCd = parseInt(reset_cooldown);
        if (isNaN(newCd) || newCd < 0) {
            res.status(400).json({message: "Value < 0"});
            return;
        }
        sysGlobals.resetCooldown = newCd;
        res.status(200).json({
            reset_cooldown: sysGlobals.resetCooldown
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/negotiation-window")
    .patch(auth, adminCheck, async (req, res) => {
        const {negotiation_window} = req.body;
        const newVal = parseInt(negotiation_window);
        if (isNaN(newVal) || newVal <= 0) {
            res.status(400).json({message: "Value <= 0"});
            return;
        }
        sysGlobals.negotiationWindow = newVal;
        res.status(200).json({
            negotiation_window: sysGlobals.negotiationWindow
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/job-start-window")
    .patch(auth, adminCheck, async (req, res) => {
        const {job_start_window} = req.body;
        const newVal = parseInt(job_start_window);
        if (isNaN(newVal) || newVal <= 0) {
            res.status(400).json({message: "Value <= 0"});
            return;
        }
        sysGlobals.jobStartWindow = newVal;
        res.status(200).json({
            job_start_window: sysGlobals.jobStartWindow
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

router.route("/availability-timeout")
    .patch(auth, adminCheck, async (req, res) => {
        const {availability_timeout} = req.body;
        const newVal = parseInt(availability_timeout);
        if (isNaN(newVal) || newVal <= 0) {
            res.status(400).json({message: "Value <= 0"});
            return;
        }
        sysGlobals.availabilityTimeout = newVal;
        res.status(200).json({
            availability_timeout: sysGlobals.availabilityTimeout
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

    
module.exports = { sysGlobals, router };