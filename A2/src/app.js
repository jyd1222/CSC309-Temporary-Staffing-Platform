'use strict';

const express = require("express");
const { rmSync } = require("fs");
const { now } = require("mongoose");
const { parse } = require("path");
const { RemoteSocket } = require("socket.io");
require("dotenv").config();

function create_app() {
    const app = express();
    app.use(express.json());
    const userRouter = require("./user");
    const {router: authRouter, auth, adminCheck} = require("./auth");

    
    app.use("/auth",authRouter);
    app.use("/users", userRouter);


    app.use((req, res) => {
        res.status(404).json({message: "Not Found."});
    })
    return app;
}

module.exports = { create_app };