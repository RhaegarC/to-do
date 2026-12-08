import { apiRequest } from "./client";

export type MemberRole = "owner" | "editor" | "viewer";

export type ListMember = {
  userId: string;
  displayName: string;
  email: string | null;
  role: MemberRole;
  joinedAt: string;
};

export async function fetchMembers(token: string, listId: string): Promise<ListMember[]> {
  const body = await apiRequest<{ members: ListMember[] }>(
    `/api/v1/lists/${encodeURIComponent(listId)}/members`,
    token,
  );

  return body.members;
}

export async function changeMemberRole(
  token: string,
  listId: string,
  userId: string,
  role: "editor" | "viewer",
): Promise<ListMember> {
  const body = await apiRequest<{ member: ListMember }>(
    `/api/v1/lists/${encodeURIComponent(listId)}/members/${encodeURIComponent(userId)}`,
    token,
    { method: "PATCH", body: JSON.stringify({ role }) },
  );

  return body.member;
}

export async function removeMember(
  token: string,
  listId: string,
  userId: string,
): Promise<void> {
  await apiRequest<void>(
    `/api/v1/lists/${encodeURIComponent(listId)}/members/${encodeURIComponent(userId)}`,
    token,
    { method: "DELETE" },
  );
}

export async function leaveList(token: string, listId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/lists/${encodeURIComponent(listId)}/leave`, token, {
    method: "POST",
  });
}

export async function transferOwnership(
  token: string,
  listId: string,
  userId: string,
): Promise<ListMember[]> {
  const body = await apiRequest<{ members: ListMember[] }>(
    `/api/v1/lists/${encodeURIComponent(listId)}/transfer`,
    token,
    { method: "POST", body: JSON.stringify({ userId }) },
  );

  return body.members;
}
