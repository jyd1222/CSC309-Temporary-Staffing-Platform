'use strict';

const express = require("express");
const { rmSync } = require("fs");
const { parse } = require("path");
const { RemoteSocket } = require("socket.io");
const cors = require("cors");
require("dotenv").config();

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

function create_app() {
    const app = express();
    app.use(cors({
        origin: FRONTEND_URL,
          methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
          allowedHeaders: ['Content-Type', 'Authorization'],
          credentials: true
        }));
    app.use(express.json());

    const userRouter = require("./user");
    const {router: authRouter, auth, adminCheck, userCheck} = require("./auth");
    const negotiationRouter = require("./negotiation");
    const positionTypeRouter = require("./positiontype");
    const businessRouter = require("./business");
    const jobsRouter = require("./jobs");
    const qualificationsRouter = require("./qualifications");
    const {router: systemRouter }= require("./system");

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