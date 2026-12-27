import type { Collaboration } from "../domain/model.ts";

export type NextStep = { mine: boolean; label: string; text: string };

/** The one thing that has to happen next in a feat, seen by `account`. */
export function nextStep(
  c: Collaboration,
  account: string,
  nameOf: (id: string) => string,
): NextStep {
  const other = nameOf(c.participants.find((p) => p !== account) ?? "");

  if (c.status === "Completed")
    return { mine: false, label: "done", text: "everything is delivered and accepted." };
  if (c.status === "Cancelled")
    return { mine: false, label: "cancelled", text: "this feat was cancelled." };

  if (c.status === "Awaiting payment")
    return c.payer === account
      ? { mine: true, label: "pay to start", text: `pay to start. ${other} records once the payment is in.` }
      : { mine: false, label: `waiting for ${other}`, text: `waiting for ${other} to pay. don't record yet.` };

  if (c.cancelBy && c.cancelBy !== account)
    return { mine: true, label: "answer the cancellation", text: `${other} wants to cancel. agree below, or talk it out in the chat.` };

  if (c.contributions.some((t) => t.recipient === account && t.status === "Delivered"))
    return { mine: true, label: "listen and accept", text: `${other} sent the files. listen, then accept or ask for changes.` };

  const owed = c.contributions.find(
    (t) => t.performer === account && ["Pending", "Revision requested"].includes(t.status),
  );
  if (owed)
    return owed.status === "Pending"
      ? { mine: true, label: "send your verse", text: "record your part, then upload the files." }
      : { mine: true, label: "send a new version", text: `${other} asked for changes. read the chat, then upload a new version.` };

  if (c.contributions.some((t) => t.performer === account && t.status === "Delivered"))
    return { mine: false, label: `waiting for ${other}`, text: `your files are in. waiting for ${other} to accept them.` };
  return { mine: false, label: `waiting for ${other}`, text: `waiting for ${other} to send the files.` };
}

/** Progress bar of a feat: what is done and where it stands now. */
export function featSteps(c: Collaboration): { label: string; done: boolean }[] {
  const all = (statuses: string[]) => c.contributions.every((t) => statuses.includes(t.status));
  return [
    { label: "agreed", done: true },
    ...(c.agreement.mode === "Paid" ? [{ label: "paid", done: c.status !== "Awaiting payment" }] : []),
    { label: "delivered", done: all(["Delivered", "Approved"]) },
    { label: "accepted", done: all(["Approved"]) },
  ];
}

const STATUS_LABELS: Record<string, string> = {
  Sent: "waiting for an answer",
  "Awaiting payment": "waiting for payment",
  Active: "in progress",
  Pending: "not sent yet",
  Delivered: "ready to review",
  "Revision requested": "changes requested",
  Approved: "accepted",
  Submitted: "sent",
  Selected: "chosen",
  Rejected: "not chosen",
  Published: "live",
};
export const statusLabel = (status: string) => STATUS_LABELS[status] ?? status.toLowerCase();
