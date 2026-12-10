import type {
  GraphTodoList,
  GraphTodoTask,
} from "../../worker/imports/mapping";

export const ownedList: GraphTodoList = {
  id: "list-owned",
  displayName: "Groceries",
  isOwner: true,
  isShared: false,
  wellknownListName: "defaultList",
};

export const sharedList: GraphTodoList = {
  id: "list-shared",
  displayName: "Team errands",
  isOwner: false,
  isShared: true,
  wellknownListName: "none",
};

export const recurringTask: GraphTodoTask = {
  id: "task-recurring",
  title: "Water the plants",
  body: { content: "Every second day" },
  importance: "high",
  status: "notStarted",
  dueDateTime: { dateTime: "2026-12-11T09:00:00.000", timeZone: "America/New_York" },
  startDateTime: { dateTime: "2026-12-11T08:00:00.000", timeZone: "America/New_York" },
  reminderDateTime: { dateTime: "2026-12-11T08:45:00.000", timeZone: "America/New_York" },
  completedDateTime: null,
  createdDateTime: "2026-12-01T10:00:00.000Z",
  lastModifiedDateTime: "2026-12-05T11:30:00.000Z",
  recurrence: {
    pattern: {
      type: "daily",
      interval: 2,
      firstDayOfWeek: "sunday",
    },
    range: {
      type: "noEnd",
      startDate: "2026-12-11",
    },
  },
  checklistItems: [
    { id: "step-1", displayName: "Fill the watering can", isChecked: true },
    { id: "step-2", displayName: "Water the ferns", isChecked: false },
  ],
  linkedResources: [
    {
      id: "link-1",
      displayName: "Plant guide",
      applicationName: "Notes",
      webUrl: "https://example.com/plants",
    },
  ],
};

export const completedTask: GraphTodoTask = {
  id: "task-completed",
  title: "Buy milk",
  body: { content: "Oat milk" },
  importance: "normal",
  status: "completed",
  dueDateTime: null,
  startDateTime: null,
  reminderDateTime: null,
  completedDateTime: { dateTime: "2026-12-09T12:00:00.000", timeZone: "UTC" },
  createdDateTime: "2026-12-08T10:00:00.000Z",
  lastModifiedDateTime: "2026-12-09T12:00:00.000Z",
  recurrence: null,
  checklistItems: [],
  linkedResources: [],
};

export const sharedTask: GraphTodoTask = {
  id: "task-shared",
  title: "Book the room",
  body: { content: "" },
  importance: "low",
  status: "notStarted",
  createdDateTime: "2026-12-02T10:00:00.000Z",
  lastModifiedDateTime: "2026-12-02T10:00:00.000Z",
  checklistItems: [],
  linkedResources: [],
};

export const attachmentTask: GraphTodoTask = {
  id: "task-attachments",
  title: "Report",
  body: { content: "" },
  importance: "normal",
  status: "notStarted",
  createdDateTime: "2026-12-02T10:00:00.000Z",
  lastModifiedDateTime: "2026-12-02T10:00:00.000Z",
  checklistItems: [],
  linkedResources: [],
  attachments: [
    {
      id: "attachment-small",
      name: "notes.txt",
      contentType: "text/plain",
      size: 5,
    },
    {
      id: "attachment-large",
      name: "video.mp4",
      contentType: "video/mp4",
      size: 26_214_401,
    },
    {
      id: "attachment-broken",
      name: "broken.bin",
      contentType: "application/octet-stream",
      size: 10,
    },
  ],
};

export const longTitleTask: GraphTodoTask = {
  ...completedTask,
  id: "task-long-title",
  title: "x".repeat(1_050),
};
