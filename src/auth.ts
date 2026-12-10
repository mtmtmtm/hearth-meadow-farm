import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

/**
 * Google sign-in for neighbor farm sharing.
 * Requires AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET (and AUTH_TRUST_HOST on Vercel).
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      allowDangerousEmailAccountLinking: true,
    }),
  ],
  session: { strategy: "jwt" },
  trustHost: true,
  pages: {
    signIn: "/",
    error: "/",
  },
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account?.provider === "google" && profile) {
        const googleProfile = profile as { sub?: string; picture?: string; email?: string; name?: string };
        token.googleSub = googleProfile.sub ?? token.sub;
        token.picture = googleProfile.picture ?? token.picture;
        if (googleProfile.name) token.name = googleProfile.name;
        if (googleProfile.email) token.email = googleProfile.email;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = typeof token.googleSub === "string" ? token.googleSub : (token.sub ?? "");
        if (typeof token.picture === "string") session.user.image = token.picture;
      }
      return session;
    },
  },
});
