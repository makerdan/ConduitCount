export type ClerkEmailAddress = {
  emailAddress: string;
  verification?: { status: string } | null;
};

export function normalizeInvitationEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getVerifiedInvitationEmails(
  emailAddresses: readonly ClerkEmailAddress[],
): string[] {
  return emailAddresses
    .filter((email) => email.verification?.status === "verified")
    .map((email) => normalizeInvitationEmail(email.emailAddress));
}

export function hasVerifiedInvitationEmail(
  emailAddresses: readonly ClerkEmailAddress[],
  email: string,
): boolean {
  const expected = normalizeInvitationEmail(email);
  return getVerifiedInvitationEmails(emailAddresses).includes(expected);
}
