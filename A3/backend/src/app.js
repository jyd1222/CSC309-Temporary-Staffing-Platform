'use strict';

const express = require("express");
const { rmSync } = require("fs");
const path = require("path");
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

    /* AI CITATION Codex completed: this app entry now exposes uploaded files as static assets so frontend avatar URLs can resolve correctly. */
    /*
     * Uploaded avatars and other binary assets are written to the backend's
     * local uploads directory by multer-based routes. Exposing that directory
     * through express.static means a stored backend path such as
     * "/uploads/businesses/123/avatar.jpg" becomes a real HTTP resource that
     * the frontend <img> tag can request after a successful upload.
     *
     * We resolve the directory relative to this file so the static mount keeps
     * working no matter which working directory the server process starts from.
     */
    app.use("/uploads", express.static(path.resolve(__dirname, "../uploads")));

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
