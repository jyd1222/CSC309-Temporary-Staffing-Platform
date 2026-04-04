
const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");

const router = Router();
const {auth, adminCheck} = require("./auth");
const {sysGlobals} = require("./sysglobals");

/* AI CITATION Codex completed: system routes now expose a readable admin settings snapshot in addition to the existing update endpoints. */
// THIS ROUTE WAS WRITTEN BY OpenAI Codex.
router.route("/")
    .get(auth, adminCheck, async (req, res) => {
        /*
         * The admin system page needs a single read endpoint so the frontend
         * can display the current timing values before a change is made. A
         * snapshot endpoint keeps the UI honest and avoids hard-coding stale
         * defaults after the settings have already been updated in memory.
         */
        res.status(200).json({
            reset_cooldown: sysGlobals.resetCooldown,
            negotiation_window: sysGlobals.negotiationWindow,
            job_start_window: sysGlobals.jobStartWindow,
            availability_timeout: sysGlobals.availabilityTimeout
        });
    })
    .all((req, res) => {
        res.status(405).json({message: "Method Not Allowed"});
    });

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

    
module.exports = { router };
