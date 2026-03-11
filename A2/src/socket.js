'use strict';

const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const {
  setIo,
  accountRoom,
  negotiationRoom,
  emitNegotiationMessage,
} = require('./realtime');

const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET || 'csc309-secret';

function socketError(socket, error, message) {
  socket.emit('negotiation:error', { error, message });
}

async function expireIfNeeded(negotiation) {
  if (!negotiation || negotiation.status !== 'active') {
    return negotiation;
  }
  if (Date.now() < new Date(negotiation.expiresAt).getTime()) {
    return negotiation;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const fresh = await tx.negotiation.findUnique({
      where: { id: negotiation.id },
      include: { interest: true },
    });
    if (!fresh || fresh.status !== 'active') {
      return fresh;
    }
    if (Date.now() < new Date(fresh.expiresAt).getTime()) {
      return fresh;
    }
    const result = await tx.negotiation.update({
      where: { id: fresh.id },
      data: {
        status: 'expired',
      },
      include: { interest: true },
    });
    await tx.interest.update({
      where: { id: fresh.interest_id },
      data: {
        candidate_interested: null,
        business_interested: null,
      },
    });
    await tx.regular.update({
      where: { account_id: fresh.candidate_id },
      data: {
        available: true,
        last_active_at: new Date(),
      },
    });
    return result;
  });

  return updated;
}

function attach_sockets(server) {
  const io = new Server(server, { cors: { origin: '*' } });
  setIo(io);

  io.on('connection', async (socket) => {
    const token = socket?.handshake?.auth?.token;
    if (!token) {
      socket.disconnect(true);
      return;
    }

    let payload = null;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      socket.disconnect(true);
      return;
    }

    const account = await prisma.account.findUnique({
      where: { id: Number(payload.id) },
      select: { id: true, role: true },
    });

    if (!account || account.role !== payload.role) {
      socket.disconnect(true);
      return;
    }

    socket.account = { id: account.id, role: account.role };
    socket.join(accountRoom(account.id));

    const activeNegotiation = await prisma.negotiation.findFirst({
      where: {
        status: 'active',
        OR: [{ candidate_id: account.id }, { business_id: account.id }],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (activeNegotiation) {
      const fresh = await expireIfNeeded(activeNegotiation);
      if (fresh && fresh.status === 'active') {
        socket.join(negotiationRoom(fresh.id));
      }
    }

    socket.on('negotiation:message', async (rawPayload = {}) => {
      try {
        if (!socket.account) {
          socketError(socket, 'Not authenticated', 'Socket is not authenticated.');
          return;
        }

        const negotiationId = Number(rawPayload.negotiation_id);
        const text = typeof rawPayload.text === 'string' ? rawPayload.text.trim() : '';
        if (!Number.isInteger(negotiationId) || text.length === 0) {
          socketError(
            socket,
            'Negotiation not found (or not active)',
            'Invalid negotiation id or text.'
          );
          return;
        }

        let negotiation = await prisma.negotiation.findUnique({
          where: { id: negotiationId },
        });

        negotiation = await expireIfNeeded(negotiation);
        if (!negotiation || negotiation.status !== 'active') {
          socketError(
            socket,
            'Negotiation not found (or not active)',
            'Negotiation does not exist or is not active.'
          );
          return;
        }

        if (
          negotiation.candidate_id !== socket.account.id &&
          negotiation.business_id !== socket.account.id
        ) {
          socketError(socket, 'Not part of this negotiation', 'You are not part of this negotiation.');
          return;
        }

        const current = await prisma.negotiation.findFirst({
          where: {
            status: 'active',
            OR: [{ candidate_id: socket.account.id }, { business_id: socket.account.id }],
          },
          orderBy: { createdAt: 'desc' },
        });

        if (!current || current.id !== negotiation.id) {
          socketError(
            socket,
            'Negotiation mismatch',
            "Negotiation id is not that of the authenticated user's active negotiation."
          );
          return;
        }

        const message = await prisma.chatMessage.create({
          data: {
            negotiation_id: negotiation.id,
            sender_id: socket.account.id,
            text,
          },
        });

        const payloadToEmit = {
          negotiation_id: negotiation.id,
          sender: {
            role: socket.account.role,
            id: socket.account.id,
          },
          text: message.text,
          createdAt: message.createdAt,
        };
        emitNegotiationMessage(negotiation.id, payloadToEmit);
      } catch (err) {
        socketError(socket, 'Negotiation not found (or not active)', err.message);
      }
    });
  });

  return io;
}

module.exports = { attach_sockets };
