export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { ApifyClient } from "apify-client";

const MAX_CONCURRENT_RUNS = 2;
const ORG_ACTOR_OWNER = "spectral-soundworks";

let orgDiscoveryLock: Promise<void> = Promise.resolve();

async function withOrgDiscoveryLock<T>(fn: () => Promise<T>): Promise<T> {
    const previous = orgDiscoveryLock;
    let release!: () => void;
    orgDiscoveryLock = new Promise<void>((resolve) => {
        release = resolve;
    });
    await previous;
    try {
        return await fn();
    } finally {
        release();
    }
}

async function getActiveRunCount(client: ApifyClient): Promise<number> {
    const result = await client.runs().list({ status: "RUNNING", limit: 20 });
    return result.items.length;
}

export async function POST(request: Request) {
    try {
        const { actorId, input } = await request.json();
        if (typeof actorId !== "string" || !actorId.trim() || !input || typeof input !== "object" || Array.isArray(input)) {
            return NextResponse.json(
                { error: "actorId and input are required" },
                { status: 400 }
            );
        }

        const personalToken = process.env.APIFY_TOKEN;
        const orgToken = process.env.APIFY_ORG_TOKEN;
        const isOrgActor = actorId.startsWith(`${ORG_ACTOR_OWNER}/`);
        const token = isOrgActor ? (orgToken || personalToken) : (personalToken || orgToken);

        if (!token) {
            return NextResponse.json(
                { error: "No Apify token configured for this search type. Please set APIFY_TOKEN and/or APIFY_ORG_TOKEN in .env." },
                { status: 500 }
            );
        }

        const client = new ApifyClient({ token });

        const startRun = async () => {
            if (isOrgActor) {
                const activeCount = await getActiveRunCount(client);
                if (activeCount >= MAX_CONCURRENT_RUNS) {
                    return {
                        limited: true as const,
                        activeCount,
                    };
                }
            }

            console.log(`[DISCOVER] Starting actor ${actorId} with ${isOrgActor ? "org" : "personal"} credentials`);
            const run = await client.actor(actorId).start(input);
            console.log(`[DISCOVER] Run started: ${run.id}`);
            return {
                limited: false as const,
                run,
            };
        };

        const outcome = isOrgActor ? await withOrgDiscoveryLock(startRun) : await startRun();

        if (outcome.limited) {
            return NextResponse.json(
                { error: `Concurrency limit reached (${MAX_CONCURRENT_RUNS} max). ${outcome.activeCount} runs are already active. Wait for one to finish and try again.` },
                { status: 429 }
            );
        }

        return NextResponse.json({
            runId: outcome.run.id,
            datasetId: outcome.run.defaultDatasetId
        });
    } catch (error: any) {
        console.error("/api/discover error", error);
        
        let detail = error.message || String(error);
        if (error.response?.body) {
            detail += ` | Response: ${typeof error.response.body === 'string' ? error.response.body.substring(0, 500) : JSON.stringify(error.response.body)}`;
        }

        const status = error.statusCode || error.response?.status || 500;
        return NextResponse.json(
            { error: "Failed to run discovery actor", detail },
            { status: status >= 400 && status < 600 ? status : 500 }
        );
    }
}
