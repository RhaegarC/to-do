import { apiBaseUrl } from "../auth/msal";
import { ApiError, apiRequest } from "./client";

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

export type ApiInvite = {
  id: string;
  email: string;
  status: InviteStatus;
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
};

export type InviteCreated = {
  invite: ApiInvite;
  invitePath: string;
  inviteUrl: string;
  emailSent: boolean;
  emailError?: "not_configured" | "provider_error";
};

export type InvitePreview =
  | {
      status: "pending";
      listName: string;
      inviterName: string;
      expiresAt: string;
    }
  | { status: "invalid" };

export type PendingInvite = {
  id: string;
  listName: string;
  inviterName: string;
  expiresAt: string;
};

async function publicRequest<T>(path: string): Promise<T> {
  if (!apiBaseUrl) {
    throw new ApiError(0, "not_configured", "The API is not configured.");
  }

  const response = await fetch(`${apiBaseUrl}${path}`);

  if (!response.ok) {
    throw new ApiError(response.status, "request_failed", "The request could not be completed.");
  }

  return (await response.json()) as T;
}

export async function createInvite(
  token: string,
  listId: string,
  email: string,
): Promise<InviteCreated> {
  return apiRequest<InviteCreated>(
    `/api/v1/lists/${encodeURIComponent(listId)}/invites`,
    token,
    { method: "POST", body: JSON.stringify({ email }) },
  );
}

export async function fetchListInvites(
  token: string,
  listId: string,
): Promise<ApiInvite[]> {
  const body = await apiRequest<{ invites: ApiInvite[] }>(
    `/api/v1/lists/${encodeURIComponent(listId)}/invites`,
    token,
  );

  return body.invites;
}

export async function revokeInvite(
  token: string,
  listId: string,
  inviteId: string,
): Promise<void> {
  await apiRequest<void>(
    `/api/v1/lists/${encodeURIComponent(listId)}/invites/${encodeURIComponent(inviteId)}`,
    token,
    { method: "DELETE" },
  );
}

export async function resendInvite(
  token: string,
  listId: string,
  inviteId: string,
): Promise<InviteCreated> {
  return apiRequest<InviteCreated>(
    `/api/v1/lists/${encodeURIComponent(listId)}/invites/${encodeURIComponent(inviteId)}/resend`,
    token,
    { method: "POST" },
  );
}

export function previewInvite(token: string): Promise<InvitePreview> {
  return publicRequest<InvitePreview>(
    `/api/v1/invites/${encodeURIComponent(token)}/preview`,
  );
}

export async function acceptInvite(
  token: string,
  inviteToken: string,
): Promise<{ list: { id: string; name: string }; role: string }> {
  return apiRequest(
    `/api/v1/invites/${encodeURIComponent(inviteToken)}/accept`,
    token,
    { method: "POST" },
  );
}

export async function fetchMyInvites(token: string): Promise<PendingInvite[]> {
  const body = await apiRequest<{ invites: PendingInvite[] }>("/api/v1/me/invites", token);

  return body.invites;
}

export function inviteUrl(path: string): string {
  return `${window.location.origin}${path}`;
}
