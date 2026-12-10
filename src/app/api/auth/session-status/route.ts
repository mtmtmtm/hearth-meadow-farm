import { NextResponse } from "next/server";
import { auth } from "@/auth";

/** Lightweight probe used by the Neighbors modal to show Google sign-in state. */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({
      signedIn: false,
      googleConfigured: Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET),
    });
  }
  return NextResponse.json({
    signedIn: true,
    googleConfigured: true,
    user: {
      id: session.user.id,
      name: session.user.name ?? null,
      email: session.user.email ?? null,
      image: session.user.image ?? null,
    },
  });
}
