const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const { sysGlobals } = require("./sysglobals");

// derive the public-facing job status from stored fields and time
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

// compute straight-line distance in km between two coordinates
function haversineDistance(lat1, lon1, lat2, lon2) {
    const toRad = (n) => (n * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return 6371.2 * c;
}

// convert business location into distance and a simple ETA estimate
function getDistanceAndEta(job, lat, lon) {
    const distance = haversineDistance(lat, lon, job.linkedBusiness.locationLat, job.linkedBusiness.locationLong);
    return {
        distance: Number(distance.toFixed(1)),
        eta: Math.round(distance / 30 * 60)
    };
}

// check whether the user is approved for this position type
async function userHasApprovedQualification(userId, positionTypeId) {
    const q = await prisma.qualification.findFirst({
        where: {
            userId,
            positionTypeId,
            status: "approved"
        }
    });
    return !!q;
}

// only live negotiations should block matching flows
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
    return !!n;
}

// businesses cannot edit/delete a job during an active negotiation
async function jobHasActiveNegotiation(jobId) {
    const now = new Date();
    const n = await prisma.negotiation.findFirst({
        where: {
            jobId,
            status: "active",
            expiresAt: { gt: now }
        }
    });
    return !!n;
}

// prevent assigning users to overlapping filled/completed jobs
async function userHasTimeConflict(userId, startTime, endTime, excludeJobId) {
    const jobs = await prisma.job.findMany({
        where: {
            workerId: userId,
            ...(excludeJobId ? { id: { not: excludeJobId } } : {})
        }
    });

    return jobs.some(j => {
        const status = getJobStatus(j);
        if (!["filled", "completed"].includes(status)) {
            return false;
        }
        const a1 = new Date(j.startTime).getTime();
        const a2 = new Date(j.endTime).getTime();
        const b1 = new Date(startTime).getTime();
        const b2 = new Date(endTime).getTime();
        return a1 < b2 && b1 < a2;
    });
}

// keep discoverability rules in one shared helper for jobs routes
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
    // keep derived availability logic in one place for jobs-related routes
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
