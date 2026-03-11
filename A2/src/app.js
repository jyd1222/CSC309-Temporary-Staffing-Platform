'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { PrismaClient } = require('@prisma/client');
const { emitNegotiationStarted } = require('./realtime');

const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET || 'csc309-secret';
const AUTH_TOKEN_TTL_SECONDS = 24 * 60 * 60;
const RESET_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const UPLOAD_ROOT = path.join(process.cwd(), 'uploads');

const systemConfig = {
  reset_cooldown: 60,
  negotiation_window: 15 * 60,
  job_start_window: 7 * 24,
  availability_timeout: 5 * 60,
};

const resetByIp = new Map();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const METHOD_NOT_ALLOWED = (req, res) => {
  sendError(res, 405, 'Method Not Allowed');
};

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function sendError(res, status, message, extras = {}) {
  res.status(status).json({ error: message, ...extras });
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateAllowedFields(payload, allowedFields) {
  if (!isPlainObject(payload)) {
    return 'Payload must be a JSON object.';
  }
  for (const key of Object.keys(payload)) {
    if (!allowedFields.includes(key)) {
      return `Unexpected field: ${key}`;
    }
  }
  return null;
}

function parseBooleanQuery(value) {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (value === true || value === 'true') {
    return { ok: true, value: true };
  }
  if (value === false || value === 'false') {
    return { ok: true, value: false };
  }
  return { ok: false, value: undefined };
}

function parsePositiveIntQuery(value, defaultValue) {
  if (value === undefined) {
    return { ok: true, value: defaultValue };
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { ok: false, value: undefined };
  }
  return { ok: true, value: parsed };
}

function parseNumberQuery(value) {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: undefined };
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return { ok: false, value: undefined };
  }
  return { ok: true, value: parsed };
}

function parseIsoDateTime(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    return null;
  }
  return new Date(ms);
}

function isValidBirthday(value) {
  if (typeof value !== 'string') {
    return false;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime());
}

function isValidEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidPassword(value) {
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    value.length <= 20 &&
    /[A-Z]/.test(value) &&
    /[a-z]/.test(value) &&
    /\d/.test(value) &&
    /[^A-Za-z0-9]/.test(value)
  );
}

function getBearerToken(req) {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') {
    return null;
  }
  const parts = auth.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
    return null;
  }
  return parts[1];
}

function toJobStatus(job, now) {
  const nowMs = now.getTime();
  const startMs = new Date(job.start_time).getTime();
  const endMs = new Date(job.end_time).getTime();

  if (job.status === 'canceled') {
    return 'canceled';
  }
  if (job.status === 'filled') {
    if (nowMs >= endMs) {
      return 'completed';
    }
    return 'filled';
  }
  if (job.status === 'completed') {
    return 'completed';
  }
  if (job.status === 'expired') {
    return 'expired';
  }
  if (job.status === 'open') {
    const remainingForNegotiation = startMs - nowMs;
    if (nowMs >= startMs || nowMs >= endMs) {
      return 'expired';
    }
    if (remainingForNegotiation < systemConfig.negotiation_window * 1000) {
      return 'expired';
    }
    return 'open';
  }
  return job.status;
}

async function expireNegotiationIfNeeded(tx, negotiation, now) {
  if (!negotiation || negotiation.status !== 'active') {
    return negotiation;
  }
  if (now.getTime() < new Date(negotiation.expiresAt).getTime()) {
    return negotiation;
  }

  const updated = await tx.negotiation.update({
    where: { id: negotiation.id },
    data: { status: 'expired' },
  });

  await tx.interest.update({
    where: { id: negotiation.interest_id },
    data: {
      candidate_interested: null,
      business_interested: null,
    },
  });

  await tx.regular.update({
    where: { account_id: negotiation.candidate_id },
    data: {
      available: true,
      last_active_at: now,
    },
  });

  return updated;
}

async function cleanupActiveNegotiationsForAccount(tx, accountId, now) {
  const candidates = await tx.negotiation.findMany({
    where: {
      status: 'active',
      OR: [{ candidate_id: accountId }, { business_id: accountId }],
    },
  });
  for (const negotiation of candidates) {
    await expireNegotiationIfNeeded(tx, negotiation, now);
  }
}

async function cleanupActiveNegotiationsForJob(tx, jobId, now) {
  const candidates = await tx.negotiation.findMany({
    where: {
      status: 'active',
      job_id: jobId,
    },
  });
  for (const negotiation of candidates) {
    await expireNegotiationIfNeeded(tx, negotiation, now);
  }
}

async function getActiveNegotiationForAccount(tx, accountId, now) {
  await cleanupActiveNegotiationsForAccount(tx, accountId, now);
  return tx.negotiation.findFirst({
    where: {
      status: 'active',
      OR: [{ candidate_id: accountId }, { business_id: accountId }],
    },
    orderBy: { createdAt: 'desc' },
  });
}

function effectiveAvailable(regular, now) {
  if (!regular.available || !regular.last_active_at) {
    return false;
  }
  const lastMs = new Date(regular.last_active_at).getTime();
  return now.getTime() - lastMs <= systemConfig.availability_timeout * 1000;
}

function intervalsOverlap(startA, endA, startB, endB) {
  const aStart = new Date(startA).getTime();
  const aEnd = new Date(endA).getTime();
  const bStart = new Date(startB).getTime();
  const bEnd = new Date(endB).getTime();
  return aStart < bEnd && bStart < aEnd;
}

async function hasTimeConflict(userId, startTime, endTime, excludeJobId = null) {
  const candidateJobs = await prisma.job.findMany({
    where: {
      worker_id: userId,
      status: { in: ['filled', 'completed'] },
      ...(excludeJobId ? { id: { not: excludeJobId } } : {}),
    },
    select: {
      start_time: true,
      end_time: true,
    },
  });

  return candidateJobs.some((job) =>
    intervalsOverlap(startTime, endTime, job.start_time, job.end_time)
  );
}

async function isDiscoverableForJob(userId, job, now) {
  const account = await prisma.account.findUnique({
    where: { id: userId },
    include: { regular: true },
  });
  if (!account || account.role !== 'regular' || !account.regular) {
    return false;
  }
  if (!account.activated || account.regular.suspended) {
    return false;
  }

  const approved = await prisma.qualification.findFirst({
    where: {
      user_id: userId,
      position_type_id: job.position_type_id,
      status: 'approved',
    },
    select: { id: true },
  });
  if (!approved || !effectiveAvailable(account.regular, now)) {
    return false;
  }

  await prisma.$transaction(async (tx) => {
    await cleanupActiveNegotiationsForAccount(tx, userId, now);
  });
  const activeNegotiation = await prisma.negotiation.findFirst({
    where: {
      status: 'active',
      OR: [{ candidate_id: userId }, { business_id: userId }],
    },
    select: { id: true },
  });
  if (activeNegotiation) {
    return false;
  }

  const conflict = await hasTimeConflict(userId, job.start_time, job.end_time, job.id);
  return !conflict;
}

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return 6371.2 * c;
}

function computeDistanceEta(lat, lon, business) {
  const distance = haversineDistanceKm(lat, lon, business.lat, business.lon);
  const eta = (distance / 30) * 60;
  return {
    distance: Number(distance.toFixed(1)),
    eta: Math.round(eta),
  };
}

function businessPublicView(business, includeAdminFields) {
  const base = {
    id: business.account_id,
    business_name: business.business_name,
    email: business.account.email,
    role: 'business',
    phone_number: business.phone_number,
    postal_address: business.postal_address,
  };
  if (includeAdminFields) {
    base.owner_name = business.owner_name;
    base.verified = business.verified;
    base.activated = business.account.activated;
  }
  return base;
}

function businessDetailView(business, includeAdminFields) {
  const base = {
    id: business.account_id,
    business_name: business.business_name,
    email: business.account.email,
    role: 'business',
    phone_number: business.phone_number,
    postal_address: business.postal_address,
    location: {
      lon: business.lon,
      lat: business.lat,
    },
    avatar: business.avatar,
    biography: business.biography,
  };
  if (includeAdminFields) {
    base.owner_name = business.owner_name;
    base.activated = business.account.activated;
    base.verified = business.verified;
    base.createdAt = business.account.createdAt;
  }
  return base;
}

function regularAdminListView(regular) {
  return {
    id: regular.account_id,
    first_name: regular.first_name,
    last_name: regular.last_name,
    email: regular.account.email,
    activated: regular.account.activated,
    suspended: regular.suspended,
    role: 'regular',
    phone_number: regular.phone_number,
    postal_address: regular.postal_address,
  };
}

function jobPublicView(job, status, includeBusiness = true) {
  const view = {
    id: job.id,
    status,
    position_type: {
      id: job.position_type.id,
      name: job.position_type.name,
    },
    salary_min: job.salary_min,
    salary_max: job.salary_max,
    start_time: job.start_time,
    end_time: job.end_time,
    updatedAt: job.updatedAt,
  };
  if (includeBusiness) {
    view.business = {
      id: job.business.account_id,
      business_name: job.business.business_name,
    };
  } else {
    view.business_id = job.business_id;
  }
  if (job.worker) {
    view.worker = {
      id: job.worker.account_id,
      first_name: job.worker.first_name,
      last_name: job.worker.last_name,
    };
  } else {
    view.worker = null;
  }
  if (job.note !== undefined) {
    view.note = job.note;
  }
  return view;
}

function setFile(relativePath, buffer) {
  const fullPath = path.join(process.cwd(), relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
}

function extForMime(mime) {
  if (mime === 'image/png') {
    return 'png';
  }
  if (mime === 'image/jpeg') {
    return 'jpg';
  }
  return null;
}

async function optionalAuth(req, res, next) {
  const token = getBearerToken(req);
  if (!token) {
    req.account = null;
    next();
    return;
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const account = await prisma.account.findUnique({
      where: { id: Number(payload.id) },
      select: { id: true, role: true },
    });
    if (!account || account.role !== payload.role) {
      req.account = null;
      next();
      return;
    }
    req.account = account;
    next();
  } catch (err) {
    req.account = null;
    next();
  }
}

async function requireAuth(req, res, next) {
  const token = getBearerToken(req);
  if (!token) {
    sendError(res, 401, 'Unauthorized');
    return;
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const account = await prisma.account.findUnique({
      where: { id: Number(payload.id) },
      select: { id: true, role: true },
    });
    if (!account || account.role !== payload.role) {
      sendError(res, 401, 'Unauthorized');
      return;
    }
    req.account = account;
    next();
  } catch (err) {
    sendError(res, 401, 'Unauthorized');
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.account) {
      sendError(res, 401, 'Unauthorized');
      return;
    }
    if (!roles.includes(req.account.role)) {
      sendError(res, 403, 'Forbidden');
      return;
    }
    next();
  };
}

function fileUploadMiddleware(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (err) {
      sendError(res, 400, 'Invalid multipart payload or file size.');
      return;
    }
    next();
  });
}

function create_app() {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use('/uploads', express.static(UPLOAD_ROOT));
  app.use((req, res, next) => {
    req.now = new Date();
    next();
  });

  app.route('/users')
    .post(
      asyncHandler(async (req, res) => {
        const payloadError = validateAllowedFields(req.body, [
          'first_name',
          'last_name',
          'email',
          'password',
          'phone_number',
          'postal_address',
          'birthday',
        ]);
        if (payloadError) {
          sendError(res, 400, payloadError);
          return;
        }

        const {
          first_name,
          last_name,
          email,
          password,
          phone_number = '',
          postal_address = '',
          birthday = '1970-01-01',
        } = req.body;

        if (
          typeof first_name !== 'string' ||
          typeof last_name !== 'string' ||
          !isValidEmail(email) ||
          !isValidPassword(password) ||
          typeof phone_number !== 'string' ||
          typeof postal_address !== 'string' ||
          !isValidBirthday(birthday)
        ) {
          sendError(res, 400, 'Invalid payload.');
          return;
        }

        const existing = await prisma.account.findUnique({ where: { email } });
        if (existing) {
          sendError(res, 409, 'Email already exists.');
          return;
        }

        const resetToken = uuidv4();
        const resetExpiresAt = new Date(req.now.getTime() + RESET_TOKEN_TTL_MS);
        const password_hash = await bcrypt.hash(password, 10);

        const account = await prisma.account.create({
          data: {
            role: 'regular',
            email,
            password_hash,
            activated: false,
            reset_token: resetToken,
            reset_expiresAt: resetExpiresAt,
            reset_used: false,
            regular: {
              create: {
                first_name,
                last_name,
                phone_number,
                postal_address,
                birthday,
                last_active_at: req.now,
              },
            },
          },
          include: { regular: true },
        });

        res.status(201).json({
          id: account.id,
          first_name: account.regular.first_name,
          last_name: account.regular.last_name,
          email: account.email,
          activated: account.activated,
          role: 'regular',
          phone_number: account.regular.phone_number,
          postal_address: account.regular.postal_address,
          birthday: account.regular.birthday,
          createdAt: account.createdAt,
          resetToken: account.reset_token,
          expiresAt: account.reset_expiresAt,
        });
      })
    )
    .get(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const allowed = ['keyword', 'activated', 'suspended', 'page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }

        const activated = parseBooleanQuery(req.query.activated);
        const suspended = parseBooleanQuery(req.query.suspended);
        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!activated.ok || !suspended.ok || !pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid query parameters.');
          return;
        }

        const keyword = req.query.keyword;
        if (keyword !== undefined && typeof keyword !== 'string') {
          sendError(res, 400, 'Invalid keyword.');
          return;
        }

        const where = {
          account: {
            role: 'regular',
            ...(activated.value !== undefined ? { activated: activated.value } : {}),
            ...(keyword ? { OR: [{ email: { contains: keyword } }] } : {}),
          },
          ...(suspended.value !== undefined ? { suspended: suspended.value } : {}),
          ...(keyword
            ? {
                OR: [
                  { first_name: { contains: keyword } },
                  { last_name: { contains: keyword } },
                  { phone_number: { contains: keyword } },
                  { postal_address: { contains: keyword } },
                ],
              }
            : {}),
        };

        const [count, rows] = await Promise.all([
          prisma.regular.count({ where }),
          prisma.regular.findMany({
            where,
            include: { account: true },
            orderBy: { account_id: 'asc' },
            skip: (pageParsed.value - 1) * limitParsed.value,
            take: limitParsed.value,
          }),
        ]);

        res.json({
          count,
          results: rows.map(regularAdminListView),
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/:userId(\\d+)/suspended')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const userId = Number(req.params.userId);
        if (!Number.isInteger(userId)) {
          sendError(res, 400, 'Invalid user id.');
          return;
        }
        const payloadErr = validateAllowedFields(req.body, ['suspended']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (typeof req.body.suspended !== 'boolean') {
          sendError(res, 400, 'suspended must be boolean.');
          return;
        }

        const regular = await prisma.regular.findUnique({
          where: { account_id: userId },
          include: { account: true },
        });
        if (!regular || regular.account.role !== 'regular') {
          sendError(res, 404, 'Regular user not found.');
          return;
        }

        const updated = await prisma.regular.update({
          where: { account_id: userId },
          data: { suspended: req.body.suspended },
          include: { account: true },
        });

        res.json(regularAdminListView(updated));
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/me')
    .get(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const account = await prisma.account.findUnique({
          where: { id: req.account.id },
          include: { regular: true },
        });
        if (!account || !account.regular) {
          sendError(res, 404, 'Regular user not found.');
          return;
        }

        res.json({
          id: account.id,
          first_name: account.regular.first_name,
          last_name: account.regular.last_name,
          email: account.email,
          activated: account.activated,
          suspended: account.regular.suspended,
          available: effectiveAvailable(account.regular, req.now),
          role: 'regular',
          phone_number: account.regular.phone_number,
          postal_address: account.regular.postal_address,
          birthday: account.regular.birthday,
          createdAt: account.createdAt,
          avatar: account.regular.avatar,
          resume: account.regular.resume,
          biography: account.regular.biography,
        });
      })
    )
    .patch(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const allowed = [
          'first_name',
          'last_name',
          'phone_number',
          'postal_address',
          'birthday',
          'avatar',
          'biography',
        ];
        const payloadErr = validateAllowedFields(req.body, allowed);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }

        const updates = {};
        for (const key of allowed) {
          if (!(key in req.body)) {
            continue;
          }
          const value = req.body[key];
          if (key === 'birthday') {
            if (!isValidBirthday(value)) {
              sendError(res, 400, 'Invalid birthday.');
              return;
            }
            updates[key] = value;
            continue;
          }
          if (key === 'avatar') {
            if (value !== null && typeof value !== 'string') {
              sendError(res, 400, 'avatar must be string or null.');
              return;
            }
            updates[key] = value;
            continue;
          }
          if (typeof value !== 'string') {
            sendError(res, 400, `Invalid field ${key}.`);
            return;
          }
          updates[key] = value;
        }

        const updated = await prisma.regular.update({
          where: { account_id: req.account.id },
          data: updates,
        });

        const response = {};
        for (const key of Object.keys(updates)) {
          response[key] = updated[key];
        }
        res.json(response);
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/me/available')
    .patch(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['available']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (typeof req.body.available !== 'boolean') {
          sendError(res, 400, 'available must be boolean.');
          return;
        }

        const user = await prisma.regular.findUnique({
          where: { account_id: req.account.id },
        });
        if (!user) {
          sendError(res, 404, 'Regular user not found.');
          return;
        }
        if (req.body.available && user.suspended) {
          sendError(res, 400, 'Suspended user cannot be available.');
          return;
        }
        if (req.body.available) {
          const approvedCount = await prisma.qualification.count({
            where: {
              user_id: req.account.id,
              status: 'approved',
            },
          });
          if (approvedCount === 0) {
            sendError(res, 400, 'No approved qualifications.');
            return;
          }
        }

        await prisma.regular.update({
          where: { account_id: req.account.id },
          data: {
            available: req.body.available,
            ...(req.body.available ? { last_active_at: req.now } : {}),
          },
        });

        res.json({ available: req.body.available });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/businesses')
    .post(
      asyncHandler(async (req, res) => {
        const payloadError = validateAllowedFields(req.body, [
          'business_name',
          'owner_name',
          'email',
          'password',
          'phone_number',
          'postal_address',
          'location',
        ]);
        if (payloadError) {
          sendError(res, 400, payloadError);
          return;
        }

        const {
          business_name,
          owner_name,
          email,
          password,
          phone_number,
          postal_address,
          location,
        } = req.body;

        if (
          typeof business_name !== 'string' ||
          typeof owner_name !== 'string' ||
          !isValidEmail(email) ||
          !isValidPassword(password) ||
          typeof phone_number !== 'string' ||
          typeof postal_address !== 'string' ||
          !isPlainObject(location) ||
          !Number.isFinite(location.lon) ||
          !Number.isFinite(location.lat)
        ) {
          sendError(res, 400, 'Invalid payload.');
          return;
        }

        const existing = await prisma.account.findUnique({ where: { email } });
        if (existing) {
          sendError(res, 409, 'Email already exists.');
          return;
        }

        const resetToken = uuidv4();
        const resetExpiresAt = new Date(req.now.getTime() + RESET_TOKEN_TTL_MS);
        const password_hash = await bcrypt.hash(password, 10);

        const account = await prisma.account.create({
          data: {
            role: 'business',
            email,
            password_hash,
            activated: false,
            reset_token: resetToken,
            reset_expiresAt: resetExpiresAt,
            reset_used: false,
            business: {
              create: {
                business_name,
                owner_name,
                phone_number,
                postal_address,
                lon: location.lon,
                lat: location.lat,
              },
            },
          },
          include: { business: true },
        });

        res.status(201).json({
          id: account.id,
          business_name: account.business.business_name,
          owner_name: account.business.owner_name,
          email: account.email,
          activated: account.activated,
          verified: account.business.verified,
          role: 'business',
          phone_number: account.business.phone_number,
          postal_address: account.business.postal_address,
          location: {
            lon: account.business.lon,
            lat: account.business.lat,
          },
          createdAt: account.createdAt,
          resetToken: account.reset_token,
          expiresAt: account.reset_expiresAt,
        });
      })
    )
    .get(
      optionalAuth,
      asyncHandler(async (req, res) => {
        const isAdmin = req.account && req.account.role === 'admin';
        const allowed = ['keyword', 'activated', 'verified', 'sort', 'order', 'page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }

        if (!isAdmin && (req.query.activated !== undefined || req.query.verified !== undefined)) {
          sendError(res, 400, 'Admin-only query fields were provided.');
          return;
        }

        const activated = parseBooleanQuery(req.query.activated);
        const verified = parseBooleanQuery(req.query.verified);
        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!activated.ok || !verified.ok || !pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid query parameters.');
          return;
        }

        const keyword = req.query.keyword;
        if (keyword !== undefined && typeof keyword !== 'string') {
          sendError(res, 400, 'Invalid keyword.');
          return;
        }

        const sort = req.query.sort || undefined;
        const order = req.query.order || 'asc';
        if (order !== 'asc' && order !== 'desc') {
          sendError(res, 400, 'Invalid order.');
          return;
        }

        const allowedSort = isAdmin
          ? ['business_name', 'email', 'owner_name']
          : ['business_name', 'email'];
        if (sort !== undefined && !allowedSort.includes(sort)) {
          sendError(res, 400, 'Invalid sort field.');
          return;
        }

        const where = {
          ...(verified.value !== undefined ? { verified: verified.value } : {}),
          ...(keyword
            ? {
                OR: [
                  { business_name: { contains: keyword } },
                  { phone_number: { contains: keyword } },
                  { postal_address: { contains: keyword } },
                  ...(isAdmin ? [{ owner_name: { contains: keyword } }] : []),
                  {
                    account: {
                      email: { contains: keyword },
                    },
                  },
                ],
              }
            : {}),
          ...(activated.value !== undefined ? { account: { activated: activated.value } } : {}),
        };

        const orderBy = [];
        if (sort === 'business_name') {
          orderBy.push({ business_name: order });
        } else if (sort === 'owner_name') {
          orderBy.push({ owner_name: order });
        } else if (sort === 'email') {
          orderBy.push({ account: { email: order } });
        }

        const [count, businesses] = await Promise.all([
          prisma.business.count({ where }),
          prisma.business.findMany({
            where,
            include: { account: true },
            ...(orderBy.length > 0 ? { orderBy } : {}),
            skip: (pageParsed.value - 1) * limitParsed.value,
            take: limitParsed.value,
          }),
        ]);

        res.json({
          count,
          results: businesses.map((b) => businessPublicView(b, isAdmin)),
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/businesses/:businessId(\\d+)')
    .get(
      optionalAuth,
      asyncHandler(async (req, res, next) => {
        if (req.params.businessId === 'me') {
          next('route');
          return;
        }
        const businessId = Number(req.params.businessId);
        if (!Number.isInteger(businessId)) {
          sendError(res, 400, 'Invalid business id.');
          return;
        }

        const business = await prisma.business.findUnique({
          where: { account_id: businessId },
          include: { account: true },
        });
        if (!business) {
          sendError(res, 404, 'Business not found.');
          return;
        }

        const isAdmin = req.account && req.account.role === 'admin';
        res.json(businessDetailView(business, isAdmin));
      })
    )
    .all((req, res, next) => {
      if (req.params.businessId === 'me') {
        next('route');
        return;
      }
      METHOD_NOT_ALLOWED(req, res);
    });

  app.route('/businesses/:businessId(\\d+)/verified')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const businessId = Number(req.params.businessId);
        if (!Number.isInteger(businessId)) {
          sendError(res, 400, 'Invalid business id.');
          return;
        }
        const payloadErr = validateAllowedFields(req.body, ['verified']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (typeof req.body.verified !== 'boolean') {
          sendError(res, 400, 'verified must be boolean.');
          return;
        }

        const business = await prisma.business.findUnique({
          where: { account_id: businessId },
        });
        if (!business) {
          sendError(res, 404, 'Business not found.');
          return;
        }

        const updated = await prisma.business.update({
          where: { account_id: businessId },
          data: { verified: req.body.verified },
          include: { account: true },
        });

        res.json({
          id: updated.account_id,
          business_name: updated.business_name,
          owner_name: updated.owner_name,
          email: updated.account.email,
          activated: updated.account.activated,
          verified: updated.verified,
          role: 'business',
          phone_number: updated.phone_number,
          postal_address: updated.postal_address,
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/businesses/me')
    .get(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const account = await prisma.account.findUnique({
          where: { id: req.account.id },
          include: { business: true },
        });
        if (!account || !account.business) {
          sendError(res, 404, 'Business not found.');
          return;
        }

        res.json({
          id: account.id,
          business_name: account.business.business_name,
          email: account.email,
          role: 'business',
          phone_number: account.business.phone_number,
          postal_address: account.business.postal_address,
          location: {
            lon: account.business.lon,
            lat: account.business.lat,
          },
          avatar: account.business.avatar,
          biography: account.business.biography,
          activated: account.activated,
          verified: account.business.verified,
          createdAt: account.createdAt,
        });
      })
    )
    .patch(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const allowed = [
          'business_name',
          'owner_name',
          'phone_number',
          'postal_address',
          'location',
          'avatar',
          'biography',
        ];
        const payloadErr = validateAllowedFields(req.body, allowed);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }

        const updates = {};
        for (const key of allowed) {
          if (!(key in req.body)) {
            continue;
          }
          const value = req.body[key];
          if (key === 'location') {
            if (
              !isPlainObject(value) ||
              !Number.isFinite(value.lon) ||
              !Number.isFinite(value.lat)
            ) {
              sendError(res, 400, 'Invalid location.');
              return;
            }
            updates.lon = value.lon;
            updates.lat = value.lat;
            continue;
          }
          if (key === 'avatar') {
            if (value !== null && typeof value !== 'string') {
              sendError(res, 400, 'avatar must be string or null.');
              return;
            }
            updates.avatar = value;
            continue;
          }
          if (typeof value !== 'string') {
            sendError(res, 400, `Invalid field ${key}.`);
            return;
          }
          updates[key] = value;
        }

        const updated = await prisma.business.update({
          where: { account_id: req.account.id },
          data: updates,
        });

        const response = {};
        if ('business_name' in updates) {
          response.business_name = updated.business_name;
        }
        if ('owner_name' in updates) {
          response.owner_name = updated.owner_name;
        }
        if ('phone_number' in updates) {
          response.phone_number = updated.phone_number;
        }
        if ('postal_address' in updates) {
          response.postal_address = updated.postal_address;
        }
        if ('lon' in updates || 'lat' in updates) {
          response.location = { lon: updated.lon, lat: updated.lat };
        }
        if ('avatar' in updates) {
          response.avatar = updated.avatar;
        }
        if ('biography' in updates) {
          response.biography = updated.biography;
        }
        res.json(response);
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/auth/resets')
    .post(
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['email']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!isValidEmail(req.body.email)) {
          sendError(res, 400, 'Invalid email.');
          return;
        }

        const ip = req.ip || req.connection.remoteAddress || 'unknown';
        const last = resetByIp.get(ip);
        if (last && req.now.getTime() - last < systemConfig.reset_cooldown * 1000) {
          sendError(res, 429, 'Too Many Requests');
          return;
        }

        const account = await prisma.account.findUnique({
          where: { email: req.body.email },
        });
        if (!account) {
          sendError(res, 404, 'Account not found.');
          return;
        }

        const resetToken = uuidv4();
        const expiresAt = new Date(req.now.getTime() + RESET_TOKEN_TTL_MS);
        await prisma.account.update({
          where: { id: account.id },
          data: {
            reset_token: resetToken,
            reset_expiresAt: expiresAt,
            reset_used: false,
          },
        });
        resetByIp.set(ip, req.now.getTime());

        res.status(202).json({
          expiresAt,
          resetToken,
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/auth/resets/:resetToken')
    .post(
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['email', 'password']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (typeof req.body.email !== 'string') {
          sendError(res, 400, 'email must be a string.');
          return;
        }
        if (req.body.password !== undefined && !isValidPassword(req.body.password)) {
          sendError(res, 400, 'Invalid password.');
          return;
        }

        const account = await prisma.account.findFirst({
          where: { reset_token: req.params.resetToken },
        });
        if (!account || account.reset_used) {
          sendError(res, 401, 'Unauthorized');
          return;
        }
        if (!account.reset_expiresAt || req.now > new Date(account.reset_expiresAt)) {
          sendError(res, 410, 'Reset token expired.');
          return;
        }
        if (account.email !== req.body.email) {
          sendError(res, 401, 'Unauthorized');
          return;
        }

        const updateData = {
          activated: true,
          reset_token: null,
          reset_expiresAt: null,
          reset_used: true,
        };
        if (req.body.password !== undefined) {
          updateData.password_hash = await bcrypt.hash(req.body.password, 10);
        }

        const updated = await prisma.account.update({
          where: { id: account.id },
          data: updateData,
        });

        res.json({
          id: updated.id,
          email: updated.email,
          role: updated.role,
          activated: updated.activated,
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/auth/tokens')
    .post(
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['email', 'password']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!isValidEmail(req.body.email) || typeof req.body.password !== 'string') {
          sendError(res, 400, 'Invalid payload.');
          return;
        }

        const account = await prisma.account.findUnique({
          where: { email: req.body.email },
        });
        if (!account) {
          sendError(res, 401, 'Invalid credentials.');
          return;
        }

        const ok = await bcrypt.compare(req.body.password, account.password_hash);
        if (!ok) {
          sendError(res, 401, 'Invalid credentials.');
          return;
        }
        if (!account.activated) {
          sendError(res, 403, 'Account not activated.');
          return;
        }

        const expiresAt = new Date(req.now.getTime() + AUTH_TOKEN_TTL_SECONDS * 1000);
        const token = jwt.sign(
          { id: account.id, role: account.role },
          JWT_SECRET,
          { expiresIn: AUTH_TOKEN_TTL_SECONDS }
        );
        res.json({ token, expiresAt });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/position-types')
    .post(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['name', 'description', 'hidden']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (
          typeof req.body.name !== 'string' ||
          typeof req.body.description !== 'string' ||
          (req.body.hidden !== undefined && typeof req.body.hidden !== 'boolean')
        ) {
          sendError(res, 400, 'Invalid payload.');
          return;
        }

        const created = await prisma.positionType.create({
          data: {
            name: req.body.name,
            description: req.body.description,
            hidden: req.body.hidden === undefined ? true : req.body.hidden,
          },
        });

        res.json({
          id: created.id,
          name: created.name,
          description: created.description,
          hidden: created.hidden,
          num_qualified: 0,
        });
      })
    )
    .get(
      requireAuth,
      requireRole('regular', 'business', 'admin'),
      asyncHandler(async (req, res) => {
        const isAdmin = req.account.role === 'admin';
        const allowed = ['keyword', 'name', 'hidden', 'num_qualified', 'page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }
        if (!isAdmin && (req.query.hidden !== undefined || req.query.num_qualified !== undefined)) {
          sendError(res, 400, 'Admin-only query fields were provided.');
          return;
        }

        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        const hiddenParsed = parseBooleanQuery(req.query.hidden);
        if (!pageParsed.ok || !limitParsed.ok || !hiddenParsed.ok) {
          sendError(res, 400, 'Invalid query parameters.');
          return;
        }

        const keyword = req.query.keyword;
        if (keyword !== undefined && typeof keyword !== 'string') {
          sendError(res, 400, 'Invalid keyword.');
          return;
        }

        const nameSort = req.query.name || 'asc';
        const numQualifiedSort = req.query.num_qualified || 'asc';
        if (!['asc', 'desc'].includes(nameSort) || !['asc', 'desc'].includes(numQualifiedSort)) {
          sendError(res, 400, 'Invalid sort order.');
          return;
        }

        const where = {
          ...(keyword
            ? {
                OR: [
                  { name: { contains: keyword } },
                  { description: { contains: keyword } },
                ],
              }
            : {}),
          ...(!isAdmin ? { hidden: false } : {}),
          ...(isAdmin && hiddenParsed.value !== undefined ? { hidden: hiddenParsed.value } : {}),
        };

        const positionTypes = await prisma.positionType.findMany({ where });
        const approvedCounts = await prisma.qualification.groupBy({
          by: ['position_type_id'],
          where: { status: 'approved' },
          _count: { _all: true },
        });
        const countMap = new Map();
        for (const c of approvedCounts) {
          countMap.set(c.position_type_id, c._count._all);
        }

        const decorated = positionTypes.map((positionType) => ({
          ...positionType,
          num_qualified: countMap.get(positionType.id) || 0,
        }));
        decorated.sort((a, b) => {
          if (isAdmin && a.num_qualified !== b.num_qualified) {
            return numQualifiedSort === 'asc'
              ? a.num_qualified - b.num_qualified
              : b.num_qualified - a.num_qualified;
          }
          return nameSort === 'asc'
            ? a.name.localeCompare(b.name)
            : b.name.localeCompare(a.name);
        });

        const count = decorated.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const paged = decorated.slice(start, start + limitParsed.value);
        const results = paged.map((positionType) => {
          const base = {
            id: positionType.id,
            name: positionType.name,
            description: positionType.description,
          };
          if (isAdmin) {
            base.hidden = positionType.hidden;
            base.num_qualified = positionType.num_qualified;
          }
          return base;
        });

        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/position-types/:positionTypeId(\\d+)')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const positionTypeId = Number(req.params.positionTypeId);
        if (!Number.isInteger(positionTypeId)) {
          sendError(res, 400, 'Invalid position type id.');
          return;
        }
        const payloadErr = validateAllowedFields(req.body, ['name', 'description', 'hidden']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }

        const updates = {};
        if ('name' in req.body) {
          if (typeof req.body.name !== 'string') {
            sendError(res, 400, 'Invalid name.');
            return;
          }
          updates.name = req.body.name;
        }
        if ('description' in req.body) {
          if (typeof req.body.description !== 'string') {
            sendError(res, 400, 'Invalid description.');
            return;
          }
          updates.description = req.body.description;
        }
        if ('hidden' in req.body) {
          if (typeof req.body.hidden !== 'boolean') {
            sendError(res, 400, 'Invalid hidden flag.');
            return;
          }
          updates.hidden = req.body.hidden;
        }

        const existing = await prisma.positionType.findUnique({
          where: { id: positionTypeId },
        });
        if (!existing) {
          sendError(res, 404, 'Position type not found.');
          return;
        }

        const updated = await prisma.positionType.update({
          where: { id: positionTypeId },
          data: updates,
        });

        const response = { id: updated.id };
        if ('name' in updates) {
          response.name = updated.name;
        }
        if ('description' in updates) {
          response.description = updated.description;
        }
        if ('hidden' in updates) {
          response.hidden = updated.hidden;
        }
        res.json(response);
      })
    )
    .delete(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const positionTypeId = Number(req.params.positionTypeId);
        if (!Number.isInteger(positionTypeId)) {
          sendError(res, 400, 'Invalid position type id.');
          return;
        }

        const existing = await prisma.positionType.findUnique({
          where: { id: positionTypeId },
        });
        if (!existing) {
          sendError(res, 404, 'Position type not found.');
          return;
        }

        const numQualified = await prisma.qualification.count({
          where: {
            position_type_id: positionTypeId,
            status: 'approved',
          },
        });
        if (numQualified > 0) {
          sendError(res, 409, 'Position type has qualified users.');
          return;
        }

        try {
          await prisma.positionType.delete({
            where: { id: positionTypeId },
          });
        } catch (err) {
          sendError(res, 409, 'Position type cannot be deleted.');
          return;
        }
        res.status(204).send();
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/system/reset-cooldown')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['reset_cooldown']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!Number.isFinite(req.body.reset_cooldown) || req.body.reset_cooldown < 0) {
          sendError(res, 400, 'reset_cooldown must be a non-negative number.');
          return;
        }
        systemConfig.reset_cooldown = req.body.reset_cooldown;
        res.json({ reset_cooldown: systemConfig.reset_cooldown });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/system/negotiation-window')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['negotiation_window']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!Number.isFinite(req.body.negotiation_window) || req.body.negotiation_window <= 0) {
          sendError(res, 400, 'negotiation_window must be > 0.');
          return;
        }
        systemConfig.negotiation_window = req.body.negotiation_window;
        res.json({ negotiation_window: systemConfig.negotiation_window });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/system/job-start-window')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['job_start_window']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!Number.isFinite(req.body.job_start_window) || req.body.job_start_window <= 0) {
          sendError(res, 400, 'job_start_window must be > 0.');
          return;
        }
        systemConfig.job_start_window = req.body.job_start_window;
        res.json({ job_start_window: systemConfig.job_start_window });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/system/availability-timeout')
    .patch(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['availability_timeout']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!Number.isFinite(req.body.availability_timeout) || req.body.availability_timeout <= 0) {
          sendError(res, 400, 'availability_timeout must be > 0.');
          return;
        }
        systemConfig.availability_timeout = req.body.availability_timeout;
        res.json({ availability_timeout: systemConfig.availability_timeout });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/qualifications')
    .get(
      requireAuth,
      requireRole('admin'),
      asyncHandler(async (req, res) => {
        const allowed = ['keyword', 'page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }

        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }
        const keyword = req.query.keyword;
        if (keyword !== undefined && typeof keyword !== 'string') {
          sendError(res, 400, 'Invalid keyword.');
          return;
        }

        const where = {
          status: { in: ['submitted', 'revised'] },
          ...(keyword
            ? {
                OR: [
                  { user: { first_name: { contains: keyword } } },
                  { user: { last_name: { contains: keyword } } },
                  { user: { phone_number: { contains: keyword } } },
                  { user: { account: { email: { contains: keyword } } } },
                ],
              }
            : {}),
        };

        const [count, rows] = await Promise.all([
          prisma.qualification.count({ where }),
          prisma.qualification.findMany({
            where,
            include: {
              user: true,
              position_type: true,
            },
            orderBy: { updatedAt: 'desc' },
            skip: (pageParsed.value - 1) * limitParsed.value,
            take: limitParsed.value,
          }),
        ]);

        res.json({
          count,
          results: rows.map((qualification) => ({
            id: qualification.id,
            status: qualification.status,
            user: {
              id: qualification.user.account_id,
              first_name: qualification.user.first_name,
              last_name: qualification.user.last_name,
            },
            position_type: {
              id: qualification.position_type.id,
              name: qualification.position_type.name,
            },
            updatedAt: qualification.updatedAt,
          })),
        });
      })
    )
    .post(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['position_type_id', 'note']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!Number.isInteger(req.body.position_type_id)) {
          sendError(res, 400, 'position_type_id must be integer.');
          return;
        }
        if (req.body.note !== undefined && typeof req.body.note !== 'string') {
          sendError(res, 400, 'Invalid note.');
          return;
        }

        const positionType = await prisma.positionType.findUnique({
          where: { id: req.body.position_type_id },
        });
        if (!positionType || positionType.hidden) {
          sendError(res, 404, 'Position type not found.');
          return;
        }

        try {
          const created = await prisma.qualification.create({
            data: {
              user_id: req.account.id,
              position_type_id: req.body.position_type_id,
              status: 'created',
              note: req.body.note || '',
            },
            include: {
              user: true,
              position_type: true,
            },
          });

          res.json({
            id: created.id,
            status: created.status,
            note: created.note,
            document: created.document,
            user: {
              id: created.user.account_id,
              first_name: created.user.first_name,
              last_name: created.user.last_name,
            },
            position_type: {
              id: created.position_type.id,
              name: created.position_type.name,
            },
            updatedAt: created.updatedAt,
          });
        } catch (err) {
          sendError(res, 409, 'Qualification already exists for this position type.');
        }
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/qualifications/:qualificationId(\\d+)')
    .get(
      requireAuth,
      requireRole('admin', 'regular', 'business'),
      asyncHandler(async (req, res) => {
        const qualificationId = Number(req.params.qualificationId);
        if (!Number.isInteger(qualificationId)) {
          sendError(res, 400, 'Invalid qualification id.');
          return;
        }

        const qualification = await prisma.qualification.findUnique({
          where: { id: qualificationId },
          include: {
            position_type: true,
            user: {
              include: { account: true },
            },
          },
        });
        if (!qualification) {
          sendError(res, 404, 'Qualification not found.');
          return;
        }

        if (req.account.role === 'regular') {
          if (qualification.user_id !== req.account.id) {
            sendError(res, 404, 'Qualification not found.');
            return;
          }
        } else if (req.account.role === 'business') {
          if (qualification.status !== 'approved') {
            sendError(res, 403, 'Forbidden');
            return;
          }

          const interests = await prisma.interest.findMany({
            where: {
              business_id: req.account.id,
              candidate_id: qualification.user_id,
              candidate_interested: true,
              job: {
                position_type_id: qualification.position_type_id,
              },
            },
            include: { job: true },
          });

          const activeMatch = interests.some((interest) => toJobStatus(interest.job, req.now) === 'open');
          if (!activeMatch) {
            sendError(res, 403, 'Forbidden');
            return;
          }
        }

        const response = {
          id: qualification.id,
          document: qualification.document,
          note: qualification.note,
          position_type: {
            id: qualification.position_type.id,
            name: qualification.position_type.name,
            description: qualification.position_type.description,
          },
          updatedAt: qualification.updatedAt,
          user: {
            id: qualification.user.account_id,
            first_name: qualification.user.first_name,
            last_name: qualification.user.last_name,
            role: 'regular',
            avatar: qualification.user.avatar,
            resume: qualification.user.resume,
            biography: qualification.user.biography,
          },
        };

        if (req.account.role !== 'business') {
          response.status = qualification.status;
          response.user.email = qualification.user.account.email;
          response.user.phone_number = qualification.user.phone_number;
          response.user.postal_address = qualification.user.postal_address;
          response.user.birthday = qualification.user.birthday;
          response.user.activated = qualification.user.account.activated;
          response.user.suspended = qualification.user.suspended;
          response.user.createdAt = qualification.user.account.createdAt;
        }

        res.json(response);
      })
    )
    .patch(
      requireAuth,
      requireRole('admin', 'regular'),
      asyncHandler(async (req, res) => {
        const qualificationId = Number(req.params.qualificationId);
        if (!Number.isInteger(qualificationId)) {
          sendError(res, 400, 'Invalid qualification id.');
          return;
        }
        const payloadErr = validateAllowedFields(req.body, ['status', 'note']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }

        if ('status' in req.body && typeof req.body.status !== 'string') {
          sendError(res, 400, 'Invalid status.');
          return;
        }
        if ('note' in req.body && typeof req.body.note !== 'string') {
          sendError(res, 400, 'Invalid note.');
          return;
        }

        const qualification = await prisma.qualification.findUnique({
          where: { id: qualificationId },
        });
        if (!qualification) {
          sendError(res, 404, 'Qualification not found.');
          return;
        }
        if (req.account.role === 'regular' && qualification.user_id !== req.account.id) {
          sendError(res, 404, 'Qualification not found.');
          return;
        }

        const updates = {};
        if ('note' in req.body) {
          updates.note = req.body.note;
        }
        if ('status' in req.body) {
          const nextStatus = req.body.status;
          if (req.account.role === 'admin') {
            const allowedCurrent = ['submitted', 'revised'];
            const allowedNext = ['approved', 'rejected'];
            if (!allowedCurrent.includes(qualification.status) || !allowedNext.includes(nextStatus)) {
              sendError(res, 403, 'Forbidden');
              return;
            }
          } else {
            const valid =
              (qualification.status === 'created' && nextStatus === 'submitted') ||
              ((qualification.status === 'approved' || qualification.status === 'rejected') &&
                nextStatus === 'revised');
            if (!valid) {
              sendError(res, 403, 'Forbidden');
              return;
            }
          }
          updates.status = nextStatus;
        }

        const updated = await prisma.qualification.update({
          where: { id: qualificationId },
          data: updates,
          include: {
            user: true,
            position_type: true,
          },
        });

        res.json({
          id: updated.id,
          status: updated.status,
          document: updated.document,
          note: updated.note,
          user: {
            id: updated.user.account_id,
            first_name: updated.user.first_name,
            last_name: updated.user.last_name,
          },
          position_type: {
            id: updated.position_type.id,
            name: updated.position_type.name,
          },
          updatedAt: updated.updatedAt,
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/me/avatar')
    .put(
      requireAuth,
      requireRole('regular'),
      fileUploadMiddleware,
      asyncHandler(async (req, res) => {
        if (!req.file) {
          sendError(res, 400, 'Missing file.');
          return;
        }
        const ext = extForMime(req.file.mimetype);
        if (!ext) {
          sendError(res, 400, 'Invalid image type.');
          return;
        }
        const relative = path.join('uploads', 'users', String(req.account.id), `avatar.${ext}`);
        setFile(relative, req.file.buffer);
        const dbPath = `/${relative.replace(/\\/g, '/')}`;
        await prisma.regular.update({
          where: { account_id: req.account.id },
          data: { avatar: dbPath },
        });
        res.json({ avatar: dbPath });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/businesses/me/avatar')
    .put(
      requireAuth,
      requireRole('business'),
      fileUploadMiddleware,
      asyncHandler(async (req, res) => {
        if (!req.file) {
          sendError(res, 400, 'Missing file.');
          return;
        }
        const ext = extForMime(req.file.mimetype);
        if (!ext) {
          sendError(res, 400, 'Invalid image type.');
          return;
        }
        const relative = path.join('uploads', 'businesses', String(req.account.id), `avatar.${ext}`);
        setFile(relative, req.file.buffer);
        const dbPath = `/${relative.replace(/\\/g, '/')}`;
        await prisma.business.update({
          where: { account_id: req.account.id },
          data: { avatar: dbPath },
        });
        res.json({ avatar: dbPath });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/me/resume')
    .put(
      requireAuth,
      requireRole('regular'),
      fileUploadMiddleware,
      asyncHandler(async (req, res) => {
        if (!req.file) {
          sendError(res, 400, 'Missing file.');
          return;
        }
        if (req.file.mimetype !== 'application/pdf') {
          sendError(res, 400, 'Only PDF documents are allowed.');
          return;
        }
        const relative = path.join('uploads', 'users', String(req.account.id), 'resume.pdf');
        setFile(relative, req.file.buffer);
        const dbPath = `/${relative.replace(/\\/g, '/')}`;
        await prisma.regular.update({
          where: { account_id: req.account.id },
          data: { resume: dbPath },
        });
        res.json({ resume: dbPath });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/qualifications/:qualificationId(\\d+)/document')
    .put(
      requireAuth,
      requireRole('regular'),
      fileUploadMiddleware,
      asyncHandler(async (req, res) => {
        const qualificationId = Number(req.params.qualificationId);
        if (!Number.isInteger(qualificationId)) {
          sendError(res, 400, 'Invalid qualification id.');
          return;
        }
        if (!req.file) {
          sendError(res, 400, 'Missing file.');
          return;
        }
        if (req.file.mimetype !== 'application/pdf') {
          sendError(res, 400, 'Only PDF documents are allowed.');
          return;
        }

        const qualification = await prisma.qualification.findUnique({
          where: { id: qualificationId },
        });
        if (!qualification || qualification.user_id !== req.account.id) {
          sendError(res, 404, 'Qualification not found.');
          return;
        }

        const relative = path.join(
          'uploads',
          'users',
          String(req.account.id),
          'position_type',
          String(qualification.position_type_id),
          'document.pdf'
        );
        setFile(relative, req.file.buffer);
        const dbPath = `/${relative.replace(/\\/g, '/')}`;
        await prisma.qualification.update({
          where: { id: qualificationId },
          data: { document: dbPath },
        });
        res.json({ document: dbPath });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs')
    .get(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const allowed = [
          'lat',
          'lon',
          'position_type_id',
          'business_id',
          'sort',
          'order',
          'page',
          'limit',
        ];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }

        const latParsed = parseNumberQuery(req.query.lat);
        const lonParsed = parseNumberQuery(req.query.lon);
        if (!latParsed.ok || !lonParsed.ok) {
          sendError(res, 400, 'Invalid lat/lon.');
          return;
        }
        if (
          (latParsed.value === undefined && lonParsed.value !== undefined) ||
          (latParsed.value !== undefined && lonParsed.value === undefined)
        ) {
          sendError(res, 400, 'lat and lon must be provided together.');
          return;
        }

        const positionTypeId =
          req.query.position_type_id !== undefined ? Number(req.query.position_type_id) : undefined;
        const businessId =
          req.query.business_id !== undefined ? Number(req.query.business_id) : undefined;
        if (
          (req.query.position_type_id !== undefined && !Number.isInteger(positionTypeId)) ||
          (req.query.business_id !== undefined && !Number.isInteger(businessId))
        ) {
          sendError(res, 400, 'Invalid filter values.');
          return;
        }

        const sort = req.query.sort || 'start_time';
        const order = req.query.order || 'asc';
        const allowedSort = ['updatedAt', 'start_time', 'salary_min', 'salary_max', 'distance', 'eta'];
        if (!allowedSort.includes(sort) || !['asc', 'desc'].includes(order)) {
          sendError(res, 400, 'Invalid sort settings.');
          return;
        }
        if ((sort === 'distance' || sort === 'eta') && latParsed.value === undefined) {
          sendError(res, 400, 'lat and lon are required when sorting by distance/eta.');
          return;
        }

        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }

        const approved = await prisma.qualification.findMany({
          where: {
            user_id: req.account.id,
            status: 'approved',
          },
          select: {
            position_type_id: true,
          },
        });
        const approvedSet = new Set(approved.map((qualification) => qualification.position_type_id));
        if (approvedSet.size === 0) {
          res.json({ count: 0, results: [] });
          return;
        }

        const jobs = await prisma.job.findMany({
          where: {
            ...(positionTypeId ? { position_type_id: positionTypeId } : {}),
            ...(businessId ? { business_id: businessId } : {}),
            position_type_id: { in: Array.from(approvedSet) },
          },
          include: {
            business: true,
            position_type: true,
            worker: true,
          },
        });

        const openJobs = [];
        for (const job of jobs) {
          const status = toJobStatus(job, req.now);
          if (status !== 'open') {
            continue;
          }
          const row = {
            ...jobPublicView(job, status, true),
          };
          if (latParsed.value !== undefined) {
            const distanceEta = computeDistanceEta(
              latParsed.value,
              lonParsed.value,
              job.business
            );
            row.distance = distanceEta.distance;
            row.eta = distanceEta.eta;
          }
          openJobs.push(row);
        }

        openJobs.sort((a, b) => {
          const va = a[sort];
          const vb = b[sort];
          if (va < vb) {
            return order === 'asc' ? -1 : 1;
          }
          if (va > vb) {
            return order === 'asc' ? 1 : -1;
          }
          return 0;
        });

        const count = openJobs.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const results = openJobs.slice(start, start + limitParsed.value);
        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/businesses/me/jobs')
    .post(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const allowed = [
          'position_type_id',
          'salary_min',
          'salary_max',
          'start_time',
          'end_time',
          'note',
        ];
        const payloadErr = validateAllowedFields(req.body, allowed);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }

        const business = await prisma.business.findUnique({
          where: { account_id: req.account.id },
        });
        if (!business || !business.verified) {
          sendError(res, 403, 'Business is not allowed to create jobs.');
          return;
        }

        const {
          position_type_id,
          salary_min,
          salary_max,
          start_time,
          end_time,
          note = '',
        } = req.body;

        if (
          !Number.isInteger(position_type_id) ||
          !Number.isFinite(salary_min) ||
          !Number.isFinite(salary_max) ||
          typeof note !== 'string'
        ) {
          sendError(res, 400, 'Invalid payload.');
          return;
        }

        const startTime = parseIsoDateTime(start_time);
        const endTime = parseIsoDateTime(end_time);
        if (!startTime || !endTime) {
          sendError(res, 400, 'Invalid time format.');
          return;
        }
        if (salary_min < 0 || salary_max < salary_min) {
          sendError(res, 400, 'Invalid salary range.');
          return;
        }
        if (endTime <= startTime) {
          sendError(res, 400, 'end_time must be after start_time.');
          return;
        }
        if (startTime <= req.now || endTime <= req.now) {
          sendError(res, 400, 'start_time and end_time must be in the future.');
          return;
        }

        const maxAhead = systemConfig.job_start_window * 60 * 60 * 1000;
        if (startTime.getTime() - req.now.getTime() > maxAhead) {
          sendError(res, 400, 'start_time is too far in the future.');
          return;
        }
        if (startTime.getTime() - req.now.getTime() < systemConfig.negotiation_window * 1000) {
          sendError(res, 400, 'Not enough time left for negotiation window.');
          return;
        }

        const positionType = await prisma.positionType.findUnique({
          where: { id: position_type_id },
        });
        if (!positionType) {
          sendError(res, 404, 'Position type not found.');
          return;
        }

        const created = await prisma.job.create({
          data: {
            business_id: req.account.id,
            position_type_id,
            note,
            salary_min,
            salary_max,
            start_time: startTime,
            end_time: endTime,
            status: 'open',
          },
          include: {
            business: true,
            position_type: true,
            worker: true,
          },
        });

        res.status(201).json({
          id: created.id,
          status: toJobStatus(created, req.now),
          position_type: {
            id: created.position_type.id,
            name: created.position_type.name,
          },
          business: {
            id: created.business.account_id,
            business_name: created.business.business_name,
          },
          worker: null,
          note: created.note,
          salary_min: created.salary_min,
          salary_max: created.salary_max,
          start_time: created.start_time,
          end_time: created.end_time,
          updatedAt: created.updatedAt,
        });
      })
    )
    .get(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const allowed = [
          'position_type_id',
          'salary_min',
          'salary_max',
          'start_time',
          'end_time',
          'status',
          'page',
          'limit',
        ];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }

        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }

        const positionTypeId =
          req.query.position_type_id !== undefined ? Number(req.query.position_type_id) : undefined;
        const salaryMinFilter =
          req.query.salary_min !== undefined ? Number(req.query.salary_min) : undefined;
        const salaryMaxFilter =
          req.query.salary_max !== undefined ? Number(req.query.salary_max) : undefined;
        if (
          (req.query.position_type_id !== undefined && !Number.isInteger(positionTypeId)) ||
          (req.query.salary_min !== undefined && !Number.isFinite(salaryMinFilter)) ||
          (req.query.salary_max !== undefined && !Number.isFinite(salaryMaxFilter))
        ) {
          sendError(res, 400, 'Invalid numeric filters.');
          return;
        }

        const startFilter = req.query.start_time ? parseIsoDateTime(req.query.start_time) : undefined;
        const endFilter = req.query.end_time ? parseIsoDateTime(req.query.end_time) : undefined;
        if ((req.query.start_time && !startFilter) || (req.query.end_time && !endFilter)) {
          sendError(res, 400, 'Invalid time filters.');
          return;
        }

        let statuses = ['open', 'filled'];
        if (req.query.status !== undefined) {
          if (Array.isArray(req.query.status)) {
            statuses = req.query.status;
          } else if (typeof req.query.status === 'string') {
            statuses = req.query.status.split(',').map((s) => s.trim()).filter(Boolean);
          } else {
            sendError(res, 400, 'Invalid status filter.');
            return;
          }
        }
        const validStatuses = ['open', 'expired', 'filled', 'canceled', 'completed'];
        if (statuses.some((status) => !validStatuses.includes(status))) {
          sendError(res, 400, 'Invalid status filter.');
          return;
        }

        const jobs = await prisma.job.findMany({
          where: {
            business_id: req.account.id,
            ...(positionTypeId ? { position_type_id: positionTypeId } : {}),
            ...(salaryMinFilter !== undefined ? { salary_min: { gte: salaryMinFilter } } : {}),
            ...(salaryMaxFilter !== undefined ? { salary_max: { gte: salaryMaxFilter } } : {}),
            ...(startFilter ? { start_time: { gte: startFilter } } : {}),
            ...(endFilter ? { end_time: { lte: endFilter } } : {}),
          },
          include: {
            position_type: true,
            worker: true,
          },
        });

        const rows = [];
        for (const job of jobs) {
          const status = toJobStatus(job, req.now);
          if (!statuses.includes(status)) {
            continue;
          }
          rows.push({
            id: job.id,
            status,
            position_type: {
              id: job.position_type.id,
              name: job.position_type.name,
            },
            business_id: job.business_id,
            worker: job.worker
              ? {
                  id: job.worker.account_id,
                  first_name: job.worker.first_name,
                  last_name: job.worker.last_name,
                }
              : null,
            salary_min: job.salary_min,
            salary_max: job.salary_max,
            start_time: job.start_time,
            end_time: job.end_time,
            updatedAt: job.updatedAt,
          });
        }

        const count = rows.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const results = rows.slice(start, start + limitParsed.value);
        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/businesses/me/jobs/:jobId(\\d+)')
    .patch(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }
        const allowed = ['salary_min', 'salary_max', 'start_time', 'end_time', 'note'];
        const payloadErr = validateAllowedFields(req.body, allowed);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
        });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }
        if (toJobStatus(job, req.now) !== 'open') {
          sendError(res, 409, 'Job can no longer be modified.');
          return;
        }

        const updates = {};
        if ('salary_min' in req.body) {
          if (!Number.isFinite(req.body.salary_min) || req.body.salary_min < 0) {
            sendError(res, 400, 'Invalid salary_min.');
            return;
          }
          updates.salary_min = req.body.salary_min;
        }
        if ('salary_max' in req.body) {
          if (!Number.isFinite(req.body.salary_max)) {
            sendError(res, 400, 'Invalid salary_max.');
            return;
          }
          updates.salary_max = req.body.salary_max;
        }
        if ('note' in req.body) {
          if (typeof req.body.note !== 'string') {
            sendError(res, 400, 'Invalid note.');
            return;
          }
          updates.note = req.body.note;
        }

        const startTime = 'start_time' in req.body ? parseIsoDateTime(req.body.start_time) : null;
        const endTime = 'end_time' in req.body ? parseIsoDateTime(req.body.end_time) : null;
        if ('start_time' in req.body && !startTime) {
          sendError(res, 400, 'Invalid start_time.');
          return;
        }
        if ('end_time' in req.body && !endTime) {
          sendError(res, 400, 'Invalid end_time.');
          return;
        }

        const newStart = startTime || new Date(job.start_time);
        const newEnd = endTime || new Date(job.end_time);
        const newSalaryMin = updates.salary_min !== undefined ? updates.salary_min : job.salary_min;
        const newSalaryMax = updates.salary_max !== undefined ? updates.salary_max : job.salary_max;
        if (newSalaryMax < newSalaryMin) {
          sendError(res, 400, 'salary_max must be >= salary_min.');
          return;
        }
        if (newEnd <= newStart) {
          sendError(res, 400, 'end_time must be after start_time.');
          return;
        }
        if (newStart <= req.now || newEnd <= req.now) {
          sendError(res, 400, 'Job times must be in the future.');
          return;
        }

        const maxAhead = systemConfig.job_start_window * 60 * 60 * 1000;
        if (newStart.getTime() - req.now.getTime() > maxAhead) {
          sendError(res, 400, 'start_time is too far in the future.');
          return;
        }
        if (newStart.getTime() - req.now.getTime() < systemConfig.negotiation_window * 1000) {
          sendError(res, 400, 'Not enough time left for negotiation window.');
          return;
        }

        if (startTime) {
          updates.start_time = startTime;
        }
        if (endTime) {
          updates.end_time = endTime;
        }

        await prisma.$transaction(async (tx) => {
          await tx.job.update({
            where: { id: jobId },
            data: updates,
          });
          await cleanupActiveNegotiationsForJob(tx, jobId, req.now);
          await tx.negotiation.updateMany({
            where: {
              job_id: jobId,
              status: 'active',
            },
            data: {
              candidate_decision: null,
              business_decision: null,
            },
          });
        });

        const updated = await prisma.job.findUnique({ where: { id: jobId } });
        const response = {
          id: jobId,
          updatedAt: updated.updatedAt,
        };
        for (const key of Object.keys(req.body)) {
          if (key === 'start_time') {
            response.start_time = updated.start_time;
          } else if (key === 'end_time') {
            response.end_time = updated.end_time;
          } else {
            response[key] = updated[key];
          }
        }
        res.json(response);
      })
    )
    .delete(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
        });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const status = toJobStatus(job, req.now);
        if (!['open', 'expired'].includes(status)) {
          sendError(res, 409, 'Only open or expired jobs can be deleted.');
          return;
        }

        await prisma.$transaction(async (tx) => {
          await cleanupActiveNegotiationsForJob(tx, jobId, req.now);
          const active = await tx.negotiation.findFirst({
            where: {
              job_id: jobId,
              status: 'active',
            },
          });
          if (active) {
            throw new Error('active_negotiation');
          }
          await tx.job.delete({
            where: { id: jobId },
          });
        }).catch((err) => {
          if (err.message === 'active_negotiation') {
            sendError(res, 409, 'Job has an active negotiation.');
            return;
          }
          throw err;
        });

        if (!res.headersSent) {
          res.status(204).send();
        }
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)')
    .get(
      requireAuth,
      requireRole('regular', 'business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }

        const latParsed = parseNumberQuery(req.query.lat);
        const lonParsed = parseNumberQuery(req.query.lon);
        if (!latParsed.ok || !lonParsed.ok) {
          sendError(res, 400, 'Invalid lat/lon.');
          return;
        }
        if (
          (latParsed.value === undefined && lonParsed.value !== undefined) ||
          (latParsed.value !== undefined && lonParsed.value === undefined)
        ) {
          sendError(res, 400, 'lat and lon must be provided together.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
          include: {
            business: true,
            position_type: true,
            worker: true,
          },
        });
        if (!job) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const status = toJobStatus(job, req.now);
        if (req.account.role === 'business') {
          if (latParsed.value !== undefined || lonParsed.value !== undefined) {
            sendError(res, 400, 'Businesses cannot specify lat/lon for this endpoint.');
            return;
          }
          if (job.business_id !== req.account.id) {
            sendError(res, 404, 'Job not found.');
            return;
          }
        } else {
          const approved = await prisma.qualification.findFirst({
            where: {
              user_id: req.account.id,
              position_type_id: job.position_type_id,
              status: 'approved',
            },
          });
          if (!approved) {
            sendError(res, 403, 'Forbidden');
            return;
          }
          const ownedByRegular = job.worker_id === req.account.id;
          if (status !== 'open' && !ownedByRegular) {
            sendError(res, 404, 'Job not found.');
            return;
          }
        }

        const response = {
          ...jobPublicView(job, status, true),
          note: job.note,
        };
        if (latParsed.value !== undefined && req.account.role === 'regular') {
          const distanceEta = computeDistanceEta(latParsed.value, lonParsed.value, job.business);
          response.distance = distanceEta.distance;
          response.eta = distanceEta.eta;
        }
        res.json(response);
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)/no-show')
    .patch(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
        });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const status = toJobStatus(job, req.now);
        const startMs = new Date(job.start_time).getTime();
        const endMs = new Date(job.end_time).getTime();
        const nowMs = req.now.getTime();
        if (status !== 'filled' || nowMs < startMs || nowMs >= endMs) {
          sendError(res, 409, 'No-show can only be reported during an active filled job.');
          return;
        }

        const updated = await prisma.$transaction(async (tx) => {
          const changedJob = await tx.job.update({
            where: { id: jobId },
            data: { status: 'canceled' },
          });
          if (job.worker_id) {
            await tx.regular.update({
              where: { account_id: job.worker_id },
              data: { suspended: true },
            });
          }
          return changedJob;
        });

        res.json({
          id: updated.id,
          status: 'canceled',
          updatedAt: updated.updatedAt,
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)/interested')
    .patch(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }
        const payloadErr = validateAllowedFields(req.body, ['interested']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (typeof req.body.interested !== 'boolean') {
          sendError(res, 400, 'interested must be boolean.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
        });
        if (!job) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const status = toJobStatus(job, req.now);
        if (status !== 'open') {
          sendError(res, 409, 'Job is no longer available.');
          return;
        }

        const approved = await prisma.qualification.findFirst({
          where: {
            user_id: req.account.id,
            position_type_id: job.position_type_id,
            status: 'approved',
          },
        });
        if (!approved) {
          sendError(res, 403, 'Forbidden');
          return;
        }

        await prisma.$transaction(async (tx) => {
          await cleanupActiveNegotiationsForAccount(tx, req.account.id, req.now);
        });
        const activeForJob = await prisma.negotiation.findFirst({
          where: {
            status: 'active',
            job_id: jobId,
            candidate_id: req.account.id,
          },
        });
        if (activeForJob) {
          sendError(res, 409, 'User is currently negotiating this job.');
          return;
        }

        let interest = await prisma.interest.findUnique({
          where: {
            job_id_candidate_id: {
              job_id: jobId,
              candidate_id: req.account.id,
            },
          },
        });

        if (!req.body.interested) {
          if (!interest || interest.candidate_interested !== true) {
            sendError(res, 400, 'No existing interest to withdraw.');
            return;
          }
          interest = await prisma.interest.update({
            where: { id: interest.id },
            data: {
              candidate_interested: null,
            },
          });
        } else if (!interest) {
          interest = await prisma.interest.create({
            data: {
              job_id: jobId,
              candidate_id: req.account.id,
              business_id: job.business_id,
              candidate_interested: true,
              business_interested: null,
            },
          });
        } else {
          interest = await prisma.interest.update({
            where: { id: interest.id },
            data: {
              candidate_interested: true,
            },
          });
        }

        if (req.body.interested) {
          await prisma.regular.update({
            where: { account_id: req.account.id },
            data: {
              available: true,
              last_active_at: req.now,
            },
          });
        }

        res.json({
          id: interest.id,
          job_id: interest.job_id,
          candidate: {
            id: interest.candidate_id,
            interested: interest.candidate_interested,
          },
          business: {
            id: interest.business_id,
            interested: interest.business_interested,
          },
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/me/invitations')
    .get(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const allowed = ['page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }
        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }

        const interests = await prisma.interest.findMany({
          where: {
            candidate_id: req.account.id,
            business_interested: true,
            NOT: { candidate_interested: true },
          },
          include: {
            job: {
              include: {
                business: true,
                position_type: true,
              },
            },
          },
        });

        const rows = interests
          .filter((interest) => toJobStatus(interest.job, req.now) === 'open')
          .map((interest) => ({
            id: interest.job.id,
            status: 'open',
            position_type: {
              id: interest.job.position_type.id,
              name: interest.job.position_type.name,
            },
            business: {
              id: interest.job.business.account_id,
              business_name: interest.job.business.business_name,
            },
            salary_min: interest.job.salary_min,
            salary_max: interest.job.salary_max,
            start_time: interest.job.start_time,
            end_time: interest.job.end_time,
            updatedAt: interest.job.updatedAt,
          }));

        const count = rows.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const results = rows.slice(start, start + limitParsed.value);
        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/users/me/interests')
    .get(
      requireAuth,
      requireRole('regular'),
      asyncHandler(async (req, res) => {
        const allowed = ['page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }
        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }

        const interests = await prisma.interest.findMany({
          where: {
            candidate_id: req.account.id,
            candidate_interested: true,
          },
          include: {
            job: {
              include: {
                business: true,
                position_type: true,
              },
            },
          },
        });

        const rows = interests
          .filter((interest) => toJobStatus(interest.job, req.now) === 'open')
          .map((interest) => ({
            interest_id: interest.id,
            mutual: interest.candidate_interested === true && interest.business_interested === true,
            job: {
              id: interest.job.id,
              status: 'open',
              position_type: {
                id: interest.job.position_type.id,
                name: interest.job.position_type.name,
              },
              business: {
                id: interest.job.business.account_id,
                business_name: interest.job.business.business_name,
              },
              salary_min: interest.job.salary_min,
              salary_max: interest.job.salary_max,
              start_time: interest.job.start_time,
              end_time: interest.job.end_time,
              updatedAt: interest.job.updatedAt,
            },
          }));

        const count = rows.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const results = rows.slice(start, start + limitParsed.value);
        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)/candidates')
    .get(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }
        const allowed = ['page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }
        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
        });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const users = await prisma.regular.findMany({
          include: {
            account: true,
          },
        });

        const interests = await prisma.interest.findMany({
          where: { job_id: jobId },
        });
        const interestMap = new Map();
        for (const interest of interests) {
          interestMap.set(interest.candidate_id, interest);
        }

        const discoverable = [];
        for (const user of users) {
          const d = await isDiscoverableForJob(user.account_id, job, req.now);
          if (!d) {
            continue;
          }
          const interest = interestMap.get(user.account_id);
          discoverable.push({
            id: user.account_id,
            first_name: user.first_name,
            last_name: user.last_name,
            invited: !!(interest && interest.business_interested === true),
          });
        }

        const count = discoverable.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const results = discoverable.slice(start, start + limitParsed.value);
        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)/candidates/:userId(\\d+)')
    .get(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        const userId = Number(req.params.userId);
        if (!Number.isInteger(jobId) || !Number.isInteger(userId)) {
          sendError(res, 400, 'Invalid ids.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
          include: {
            position_type: true,
          },
        });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const user = await prisma.regular.findUnique({
          where: { account_id: userId },
          include: {
            account: true,
          },
        });
        if (!user) {
          sendError(res, 404, 'User not found.');
          return;
        }

        const isFilledCandidateUntilEnd =
          job.worker_id === userId && req.now.getTime() < new Date(job.end_time).getTime();
        if (!isFilledCandidateUntilEnd) {
          const discoverable = await isDiscoverableForJob(userId, job, req.now);
          if (!discoverable) {
            sendError(res, 403, 'Forbidden');
            return;
          }
        }

        const qualification = await prisma.qualification.findFirst({
          where: {
            user_id: userId,
            position_type_id: job.position_type_id,
            status: 'approved',
          },
        });
        if (!qualification) {
          sendError(res, 403, 'Forbidden');
          return;
        }

        const status = toJobStatus(job, req.now);
        const response = {
          user: {
            id: user.account_id,
            first_name: user.first_name,
            last_name: user.last_name,
            avatar: user.avatar,
            resume: user.resume,
            biography: user.biography,
            qualification: {
              id: qualification.id,
              position_type_id: qualification.position_type_id,
              document: qualification.document,
              note: qualification.note,
              updatedAt: qualification.updatedAt,
            },
          },
          job: {
            id: job.id,
            status,
            position_type: {
              id: job.position_type.id,
              name: job.position_type.name,
              description: job.position_type.description,
            },
            start_time: job.start_time,
            end_time: job.end_time,
          },
        };

        if (job.worker_id === userId) {
          response.user.email = user.account.email;
          response.user.phone_number = user.phone_number;
        }

        res.json(response);
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)/candidates/:userId(\\d+)/interested')
    .patch(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        const userId = Number(req.params.userId);
        if (!Number.isInteger(jobId) || !Number.isInteger(userId)) {
          sendError(res, 400, 'Invalid ids.');
          return;
        }
        const payloadErr = validateAllowedFields(req.body, ['interested']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (typeof req.body.interested !== 'boolean') {
          sendError(res, 400, 'interested must be boolean.');
          return;
        }

        const job = await prisma.job.findUnique({
          where: { id: jobId },
        });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }
        if (toJobStatus(job, req.now) !== 'open') {
          sendError(res, 409, 'Job is not open.');
          return;
        }

        const user = await prisma.regular.findUnique({
          where: { account_id: userId },
        });
        if (!user) {
          sendError(res, 404, 'User not found.');
          return;
        }

        const discoverable = await isDiscoverableForJob(userId, job, req.now);
        if (!discoverable) {
          sendError(res, 403, 'Forbidden');
          return;
        }

        let interest = await prisma.interest.findUnique({
          where: {
            job_id_candidate_id: {
              job_id: jobId,
              candidate_id: userId,
            },
          },
        });

        if (!req.body.interested) {
          if (!interest || interest.business_interested !== true) {
            sendError(res, 400, 'No existing invitation to withdraw.');
            return;
          }
          interest = await prisma.interest.update({
            where: { id: interest.id },
            data: {
              business_interested: null,
            },
          });
        } else if (!interest) {
          interest = await prisma.interest.create({
            data: {
              job_id: jobId,
              candidate_id: userId,
              business_id: req.account.id,
              candidate_interested: null,
              business_interested: true,
            },
          });
        } else {
          interest = await prisma.interest.update({
            where: { id: interest.id },
            data: {
              business_interested: true,
            },
          });
        }

        res.json({
          id: interest.id,
          job_id: interest.job_id,
          candidate: {
            id: interest.candidate_id,
            interested: interest.candidate_interested,
          },
          business: {
            id: interest.business_id,
            interested: interest.business_interested,
          },
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/jobs/:jobId(\\d+)/interests')
    .get(
      requireAuth,
      requireRole('business'),
      asyncHandler(async (req, res) => {
        const jobId = Number(req.params.jobId);
        if (!Number.isInteger(jobId)) {
          sendError(res, 400, 'Invalid job id.');
          return;
        }
        const allowed = ['page', 'limit'];
        const queryErr = validateAllowedFields(req.query, allowed);
        if (queryErr) {
          sendError(res, 400, queryErr);
          return;
        }
        const pageParsed = parsePositiveIntQuery(req.query.page, 1);
        const limitParsed = parsePositiveIntQuery(req.query.limit, 10);
        if (!pageParsed.ok || !limitParsed.ok) {
          sendError(res, 400, 'Invalid pagination.');
          return;
        }

        const job = await prisma.job.findUnique({ where: { id: jobId } });
        if (!job || job.business_id !== req.account.id) {
          sendError(res, 404, 'Job not found.');
          return;
        }

        const interests = await prisma.interest.findMany({
          where: {
            job_id: jobId,
            candidate_interested: true,
          },
          include: {
            candidate: true,
          },
        });

        const rows = interests.map((interest) => ({
          interest_id: interest.id,
          mutual: interest.candidate_interested === true && interest.business_interested === true,
          user: {
            id: interest.candidate.account_id,
            first_name: interest.candidate.first_name,
            last_name: interest.candidate.last_name,
          },
        }));
        const count = rows.length;
        const start = (pageParsed.value - 1) * limitParsed.value;
        const results = rows.slice(start, start + limitParsed.value);
        res.json({ count, results });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/negotiations')
    .post(
      requireAuth,
      requireRole('regular', 'business'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['interest_id']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!Number.isInteger(req.body.interest_id)) {
          sendError(res, 400, 'interest_id must be integer.');
          return;
        }

        const interest = await prisma.interest.findUnique({
          where: { id: req.body.interest_id },
          include: {
            job: {
              include: {
                business: true,
                position_type: true,
              },
            },
            candidate: true,
          },
        });
        if (!interest) {
          sendError(res, 404, 'Interest not found.');
          return;
        }
        if (req.account.id !== interest.candidate_id && req.account.id !== interest.business_id) {
          sendError(res, 404, 'Interest not found.');
          return;
        }
        if (!(interest.candidate_interested === true && interest.business_interested === true)) {
          sendError(res, 403, 'Interest is not mutual.');
          return;
        }

        const discoverable = await isDiscoverableForJob(interest.candidate_id, interest.job, req.now);
        if (!discoverable) {
          sendError(res, 403, 'Candidate is not discoverable.');
          return;
        }
        if (toJobStatus(interest.job, req.now) !== 'open') {
          sendError(res, 409, 'Job is not in a negotiable state.');
          return;
        }

        const txResult = await prisma.$transaction(async (tx) => {
          await cleanupActiveNegotiationsForAccount(tx, interest.candidate_id, req.now);
          await cleanupActiveNegotiationsForAccount(tx, interest.business_id, req.now);
          await cleanupActiveNegotiationsForJob(tx, interest.job_id, req.now);

          const existing = await tx.negotiation.findFirst({
            where: {
              interest_id: interest.id,
              status: 'active',
            },
          });
          if (existing) {
            return { created: false, negotiation: existing };
          }

          const blockers = await tx.negotiation.findMany({
            where: {
              status: 'active',
              OR: [
                { candidate_id: interest.candidate_id },
                { business_id: interest.business_id },
                { job_id: interest.job_id },
              ],
            },
            select: { id: true, expiresAt: true },
          });
          if (blockers.length > 0) {
            const waitSeconds = Math.max(
              0,
              Math.ceil(
                (Math.min(...blockers.map((blocker) => new Date(blocker.expiresAt).getTime())) -
                  req.now.getTime()) / 1000
              )
            );
            return { created: false, conflict: true, waitSeconds };
          }

          const expiresAt = new Date(req.now.getTime() + systemConfig.negotiation_window * 1000);
          const negotiation = await tx.negotiation.create({
            data: {
              interest_id: interest.id,
              job_id: interest.job_id,
              candidate_id: interest.candidate_id,
              business_id: interest.business_id,
              status: 'active',
              expiresAt,
            },
          });
          return { created: true, negotiation };
        });

        if (txResult.conflict) {
          sendError(res, 409, 'Another active negotiation blocks this one.', {
            wait_seconds: txResult.waitSeconds,
          });
          return;
        }

        const negotiation = await prisma.negotiation.findUnique({
          where: { id: txResult.negotiation.id },
          include: {
            job: {
              include: {
                business: true,
                position_type: true,
              },
            },
            candidate: true,
          },
        });

        if (txResult.created) {
          emitNegotiationStarted(negotiation.id, negotiation.business_id, negotiation.candidate_id);
        }

        const body = {
          id: negotiation.id,
          status: negotiation.status,
          createdAt: negotiation.createdAt,
          updatedAt: negotiation.updatedAt,
          expiresAt: negotiation.expiresAt,
          job: {
            id: negotiation.job.id,
            status: toJobStatus(negotiation.job, req.now),
            position_type: {
              id: negotiation.job.position_type.id,
              name: negotiation.job.position_type.name,
            },
            business: {
              id: negotiation.job.business.account_id,
              business_name: negotiation.job.business.business_name,
            },
            salary_min: negotiation.job.salary_min,
            salary_max: negotiation.job.salary_max,
            start_time: negotiation.job.start_time,
            end_time: negotiation.job.end_time,
          },
          user: {
            id: negotiation.candidate.account_id,
            first_name: negotiation.candidate.first_name,
            last_name: negotiation.candidate.last_name,
          },
          decisions: {
            candidate: negotiation.candidate_decision,
            business: negotiation.business_decision,
          },
        };
        res.status(txResult.created ? 201 : 200).json(body);
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/negotiations/me')
    .get(
      requireAuth,
      requireRole('regular', 'business'),
      asyncHandler(async (req, res) => {
        const negotiation = await prisma.$transaction(async (tx) => {
          const active = await getActiveNegotiationForAccount(tx, req.account.id, req.now);
          if (!active) {
            return null;
          }
          return tx.negotiation.findUnique({
            where: { id: active.id },
            include: {
              job: {
                include: {
                  business: true,
                  position_type: true,
                },
              },
              candidate: true,
            },
          });
        });
        if (!negotiation) {
          sendError(res, 404, 'No active negotiation.');
          return;
        }

        res.json({
          id: negotiation.id,
          status: negotiation.status,
          createdAt: negotiation.createdAt,
          expiresAt: negotiation.expiresAt,
          updatedAt: negotiation.updatedAt,
          job: {
            id: negotiation.job.id,
            status: toJobStatus(negotiation.job, req.now),
            position_type: {
              id: negotiation.job.position_type.id,
              name: negotiation.job.position_type.name,
            },
            business: {
              id: negotiation.job.business.account_id,
              business_name: negotiation.job.business.business_name,
            },
            salary_min: negotiation.job.salary_min,
            salary_max: negotiation.job.salary_max,
            start_time: negotiation.job.start_time,
            end_time: negotiation.job.end_time,
            updatedAt: negotiation.job.updatedAt,
          },
          user: {
            id: negotiation.candidate.account_id,
            first_name: negotiation.candidate.first_name,
            last_name: negotiation.candidate.last_name,
          },
          decisions: {
            candidate: negotiation.candidate_decision,
            business: negotiation.business_decision,
          },
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.route('/negotiations/me/decision')
    .patch(
      requireAuth,
      requireRole('regular', 'business'),
      asyncHandler(async (req, res) => {
        const payloadErr = validateAllowedFields(req.body, ['decision', 'negotiation_id']);
        if (payloadErr) {
          sendError(res, 400, payloadErr);
          return;
        }
        if (!['accept', 'decline'].includes(req.body.decision) || !Number.isInteger(req.body.negotiation_id)) {
          sendError(res, 400, 'Invalid payload.');
          return;
        }

        const result = await prisma.$transaction(async (tx) => {
          const active = await getActiveNegotiationForAccount(tx, req.account.id, req.now);
          if (!active) {
            return { notFound: true };
          }
          if (active.id !== req.body.negotiation_id) {
            return { conflict: true };
          }

          let updated = await tx.negotiation.update({
            where: { id: active.id },
            data:
              req.account.role === 'regular'
                ? { candidate_decision: req.body.decision }
                : { business_decision: req.body.decision },
          });

          const candidateDecision =
            req.account.role === 'regular' ? req.body.decision : updated.candidate_decision;
          const businessDecision =
            req.account.role === 'business' ? req.body.decision : updated.business_decision;

          if (candidateDecision === 'decline' || businessDecision === 'decline') {
            updated = await tx.negotiation.update({
              where: { id: active.id },
              data: { status: 'failed' },
            });
            await tx.interest.update({
              where: { id: updated.interest_id },
              data: {
                candidate_interested: null,
                business_interested: null,
              },
            });
            await tx.regular.update({
              where: { account_id: updated.candidate_id },
              data: {
                available: true,
                last_active_at: req.now,
              },
            });
            return { negotiation: updated };
          }

          if (candidateDecision === 'accept' && businessDecision === 'accept') {
            updated = await tx.negotiation.update({
              where: { id: active.id },
              data: { status: 'success' },
            });
            await tx.job.update({
              where: { id: updated.job_id },
              data: {
                status: 'filled',
                worker_id: updated.candidate_id,
              },
            });
            await tx.regular.update({
              where: { account_id: updated.candidate_id },
              data: {
                last_active_at: req.now,
              },
            });
            return { negotiation: updated };
          }

          return { negotiation: updated };
        });

        if (result.notFound) {
          sendError(res, 404, 'No active negotiation.');
          return;
        }
        if (result.conflict) {
          sendError(res, 409, 'Negotiation mismatch.');
          return;
        }

        const negotiation = await prisma.negotiation.findUnique({
          where: { id: result.negotiation.id },
        });
        res.json({
          id: negotiation.id,
          status: negotiation.status,
          createdAt: negotiation.createdAt,
          expiresAt: negotiation.expiresAt,
          updatedAt: negotiation.updatedAt,
          decisions: {
            candidate: negotiation.candidate_decision,
            business: negotiation.business_decision,
          },
        });
      })
    )
    .all(METHOD_NOT_ALLOWED);

  app.use((req, res) => {
    sendError(res, 404, 'Not Found');
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      sendError(res, 400, 'Invalid JSON payload.');
      return;
    }
    sendError(res, 500, 'Internal Server Error');
  });

  return app;
}

module.exports = { create_app };
