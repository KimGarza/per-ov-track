export const supportAdminEmail = "support@crimsonrhythm.app";

export function isSupportAdmin(profile?: { email?: string; email_verified?: boolean | string } | null) {
  return profile?.email?.trim().toLowerCase() === supportAdminEmail &&
    (profile.email_verified === true || profile.email_verified === "true");
}
