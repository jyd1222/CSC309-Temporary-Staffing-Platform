'use strict';
const jwt = require("jsonwebtoken");
const { Server } = require('socket.io');
const { prisma } = require('./jobutils');

let io;
function attach_sockets(server) {
  io = new Server(server, { cors: { origin: '*' } });

  io.on('connection', (socket) => {
    // new nego
    const token = socket.handshake.auth?.token;
    if (!token) {
      socket.disconnect();
      return;
    }
    try {
      let _user = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = _user.id;
      socket.join(`account:${socket.userId}`);
    } catch (e) {
      socket.disconnect();
      return;
    }
    // payload reception = socket.on from client
    socket.on("negotiation:message", async (payload) => {
      const {negotiation_id, text} = payload;
      if (!socket.userId) {
        socket.emit("negotiation:error", {error: "Not authenticated", message: "You are not allowed to do this"});
        return;
      }
      let nId = parseInt(negotiation_id);
      if (isNaN(nId)) {
        // nos pec for this so im assuming this is the same error expected
        socket.emit("negotiation:error", {error: "Negotiation not found", message: "error 404"});
        return;
      }
      const ng = await prisma.negotiation.findUnique({
        include: {interest:true, job:true},
        where: {id:nId}
      });
      if (!ng) {
        socket.emit("negotiation:error", {error: "Negotiation not found", message: "error 404"});
        return;
      }
      if (socket.userId !== ng.interest.userId && socket.userId !== ng.job.businessId) {
        socket.emit("negotiation:error", {error: "Not part of this negotiation", message: "error"});
        return;
      }
      if (ng.status !== "active") {
        socket.emit("negotiation:error", {error: "Negotiation not active", message: "error"});
        return;
      }
      const currActive = await prisma.negotiation.findFirst({
        where: {
          status: "active",
          OR: [
            {job: {businessId: socket.userId}},
            {interest: {userId: socket.userId}}
          ]
        }
      });
      if (!currActive) {
        socket.emit("negotiation:error", {error: "Negotiation mismatch", message: "error 404"});
        return;
      }
      if (currActive.id !== nId) {
        socket.emit("negotiation:error", {error: "Negotiation not active", message: "error 404"});
        return;
      }
      const now = new Date();
      // and server RESPONSE = io.to. 
      io.to(`negotiation:${nId}`).emit("negotiation:message", {
        negotiation_id: nId,
        sender: {
          role: (socket.userId == ng.job.businessId) ? "business" : "regular",
          id: socket.userId
        },
        text,
        createdAt: now.toISOString()
      });
    });
  });
  return io;
}
function _io() { return io; }
module.exports = { attach_sockets, _io};