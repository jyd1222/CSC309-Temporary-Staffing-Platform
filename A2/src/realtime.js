'use strict';

let ioRef = null;

function setIo(io) {
  ioRef = io;
}

function getIo() {
  return ioRef;
}

function accountRoom(accountId) {
  return `account:${accountId}`;
}

function negotiationRoom(negotiationId) {
  return `negotiation:${negotiationId}`;
}

function joinAccountSocketsToNegotiation(accountId, negotiationId) {
  if (!ioRef) {
    return;
  }
  ioRef.in(accountRoom(accountId)).socketsJoin(negotiationRoom(negotiationId));
}

function emitNegotiationStarted(negotiationId, businessId, candidateId) {
  if (!ioRef) {
    return;
  }
  const payload = { negotiation_id: negotiationId };
  ioRef.to(accountRoom(businessId)).emit('negotiation:started', payload);
  ioRef.to(accountRoom(candidateId)).emit('negotiation:started', payload);
  joinAccountSocketsToNegotiation(businessId, negotiationId);
  joinAccountSocketsToNegotiation(candidateId, negotiationId);
}

function emitNegotiationMessage(negotiationId, messagePayload) {
  if (!ioRef) {
    return;
  }
  ioRef.to(negotiationRoom(negotiationId)).emit('negotiation:message', messagePayload);
}

module.exports = {
  setIo,
  getIo,
  accountRoom,
  negotiationRoom,
  joinAccountSocketsToNegotiation,
  emitNegotiationStarted,
  emitNegotiationMessage,
};
