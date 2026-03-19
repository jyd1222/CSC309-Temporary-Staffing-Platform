const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const { sysGlobals } = require("./sysglobals");


function getJobStatus(job, now = new Date()) {
    const nowMs = now.getTime();
    const startMs = new Date(job.startTime).getTime();
    const endMs = new Date(job.endTime).getTime();
    const canNegotiate = startMs - nowMs >= sysGlobals.negotiationWindow * 1000;

    if (job.status === "canceled") {
        return "canceled";
    }
    if (job.status === "filled") {
        return (nowMs >= endMs) ? "completed" : "filled";
    }
    if (job.status === "completed") {
        return "completed";
    }
    if (job.status === "expired") {
        return "expired";
    }
    if (nowMs >= startMs || nowMs >= endMs || !canNegotiate) {
        return "expired";
    }
    return "open";
}

function getDistanceAndEta(job, userLat, userLon) {
    const toRad = (deg) => deg * Math.PI / 180;

    const lat1 = userLat;
    const lon1 = userLon;
    const lat2 = job.linkedBusiness.locationLat;
    const lon2 = job.linkedBusiness.locationLong;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const distance = 6371 * c; 

    return {
        distance: Number(distance.toFixed(1)),
        eta: Math.round(distance / 30 * 60) 
    };
}

async function userHasApprovedQualification(userId, positionTypeId) {
    const q = await prisma.qualification.findFirst({
        where: {
            userId,
            positionTypeId,
            status: "approved"
        }
    });
    return q !== null;
}

async function userHasActiveNegotiation(userId) {
    const now = new Date();
    const n = await prisma.negotiation.findFirst({
        where: {
            status: "active",
            expiresAt: { gt: now },
            interest: {
                userId
            }
        }
    });
    return n !== null;
}

async function jobHasActiveNegotiation(jobId) {
    const now = new Date();
    const n = await prisma.negotiation.findFirst({
        where: {
            jobId,
            status: "active",
            expiresAt: { gt: now }
        }
    });
    return n !== null;
}

async function userHasTimeConflict(userId, startTime, endTime, excludeJobId) {
    const whereClause = { workerId: userId };

    if (excludeJobId) {
        whereClause.id = { not: excludeJobId };
    }

    const jobs = await prisma.job.findMany({
        where: whereClause
    });

    for (const job of jobs) {
        const status = getJobStatus(job);
        if (status !== "filled" && status !== "completed") {
            continue;
        }

        const existingStart = new Date(job.startTime).getTime();
        const existingEnd = new Date(job.endTime).getTime();
        const newStart = new Date(startTime).getTime();
        const newEnd = new Date(endTime).getTime();

        if (existingStart < newEnd && newStart < existingEnd) {
            return true;
        }
    }
    return false;
}

async function isUserDiscoverable(userId, job, now = new Date()) {
    const user = await prisma.user.findUnique({
        where: { accountId: userId },
        include: { linkedAccount: true }
    });
    if (!user) {
        return false;
    }
    if (!user.linkedAccount.activated || user.linkedAccount.suspended) {
        return false;
    }
    if (!user.available) {
        return false;
    }
    if ((now.getTime() - new Date(user.lastSeen).getTime()) > sysGlobals.availabilityTimeout * 1000) {
        return false;
    }
    if (!await userHasApprovedQualification(userId, job.positionTypeId)) {
        return false;
    }
    if (await userHasActiveNegotiation(userId)) {
        return false;
    }
    if (await userHasTimeConflict(userId, job.startTime, job.endTime, job.id)) {
        return false;
    }
    return true;
}

module.exports = {
    prisma,
    getJobStatus,
    getDistanceAndEta,
    userHasApprovedQualification,
    userHasActiveNegotiation,
    jobHasActiveNegotiation,
    userHasTimeConflict,
    isUserDiscoverable
};
