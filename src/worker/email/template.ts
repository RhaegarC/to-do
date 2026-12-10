function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function buildInviteEmail(input: {
  listName: string;
  inviterName: string;
  inviteUrl: string;
}) {
  const listName = escapeHtml(input.listName);
  const inviterName = escapeHtml(input.inviterName);
  const inviteUrl = escapeHtml(input.inviteUrl);

  return {
    subject: `${input.inviterName} shared “${input.listName}” with you`,
    text: [
      `${input.inviterName} invited you to collaborate on the shared list “${input.listName}”.`,
      "",
      "You will be able to view and edit every item in the list after joining.",
      "",
      `Join here: ${input.inviteUrl}`,
      "",
      "This invitation expires in 7 days.",
    ].join("\n"),
    html: [
      `<p>${inviterName} invited you to collaborate on the shared list <strong>${listName}</strong>.</p>`,
      "<p>You will be able to view and edit every item in the list after joining.</p>",
      `<p><a href="${inviteUrl}">Join the list</a></p>`,
      "<p>This invitation expires in 7 days.</p>",
    ].join(""),
  };
}
