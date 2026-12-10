export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { LeadIngestService, LeadSuppressedError, LeadPayload } from "@/lib/lead-ingest-service";

export async function POST(request: Request) {
  try {
    const payload: LeadPayload = await request.json();
    const service = new LeadIngestService();
    const result = await service.ingestLead(payload);
    
    return NextResponse.json({ 
      success: true, 
      ...result 
    }, { status: 200 });
  } catch (error: any) {
    if (error instanceof LeadSuppressedError) {
      return NextResponse.json({ success: true, skipped: true, reason: "Artist is excluded from future leads." });
    }
    console.error("[INGEST_ROUTE_ERROR]:", error);
    return NextResponse.json({ 
      success: false, 
      error: error.message || "Internal Server Error" 
    }, { status: 500 });
  }
}
