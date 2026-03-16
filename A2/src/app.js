'use strict';

const express = require("express");
const { rmSync } = require("fs");
const { parse } = require("path");
const { RemoteSocket } = require("socket.io");
require("dotenv").config();

function create_app() {
    const app = express();
    app.use(express.json());
    const userRouter = require("./user");
    const {router: authRouter, auth, adminCheck, userCheck} = require("./auth");
    const negotiationRouter = require("./negotiation");
    const positionTypeRouter = require("./positiontype");
    const businessRouter = require("./business");
    const jobsRouter = require("./jobs");
    const qualificationsRouter = require("./qualifications");
    const {router: systemRouter, sysGlobals }= require("./system");

    app.use("/auth",authRouter);
    app.use("/users", userRouter);
    app.use("/negotiations", negotiationRouter);
    app.use("/position-types", positionTypeRouter);
    app.use("/businesses", businessRouter);
    app.use("/jobs", jobsRouter);
    app.use("/qualifications", qualificationsRouter);
    app.use("/system", systemRouter);

    app.use((req, res) => {
        res.status(404).json({message: "Not Found."});
    })
    return app;
}

module.exports = { create_app };