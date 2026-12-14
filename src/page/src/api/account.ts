import { DELETION_CONFIRMATION } from "../../../shared/account";
import { apiRequest } from "./client";
import type { ListMember } from "./members";

export type DeletionPreflight = {
  blocked: boolean;
  ownedSharedLists: Array<{
    id: string;
    name: string;
    members: ListMember[];
  }>;
  disclosure: string;
};

export async function fetchDeletionPreflight(token: string): Promise<DeletionPreflight> {
  return apiRequest<DeletionPreflight>("/api/v1/me/deletion", token);
}

export async function deleteAccount(token: string): Promise<void> {
  await apiRequest<void>("/api/v1/me", token, {
    method: "DELETE",
    body: JSON.stringify({ confirmation: DELETION_CONFIRMATION }),
  });
}
