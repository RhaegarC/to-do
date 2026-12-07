CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`uploaded_by` text,
	`r2_key` text NOT NULL,
	`file_name` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`import_status` text DEFAULT 'local' NOT NULL,
	`graph_attachment_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "attachments_file_name_length_check" CHECK(length("attachments"."file_name") between 1 and 255),
	CONSTRAINT "attachments_size_bytes_check" CHECK("attachments"."size_bytes" between 0 and 26214400),
	CONSTRAINT "attachments_import_status_check" CHECK("attachments"."import_status" in ('local', 'ready', 'skipped_too_large', 'skipped_error'))
);
--> statement-breakpoint
CREATE INDEX `attachments_task_idx` ON `attachments` (`task_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_r2_key_idx` ON `attachments` (`r2_key`);--> statement-breakpoint
CREATE TABLE `export_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`list_count` integer NOT NULL,
	`task_count` integer NOT NULL,
	`attachment_count` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `export_events_created_idx` ON `export_events` (`created_at`);--> statement-breakpoint
CREATE TABLE `graph_import_map` (
	`user_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`graph_id` text NOT NULL,
	`local_id` text NOT NULL,
	`imported_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `entity_type`, `graph_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "graph_import_map_entity_type_check" CHECK("graph_import_map"."entity_type" in ('list', 'task', 'step', 'attachment', 'linked_resource'))
);
--> statement-breakpoint
CREATE INDEX `graph_import_map_user_local_idx` ON `graph_import_map` (`user_id`,`local_id`);--> statement-breakpoint
CREATE TABLE `graph_tombstones` (
	`user_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`graph_id` text NOT NULL,
	`deleted_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `entity_type`, `graph_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "graph_tombstones_entity_type_check" CHECK("graph_tombstones"."entity_type" in ('list', 'task', 'step', 'attachment', 'linked_resource'))
);
--> statement-breakpoint
CREATE TABLE `import_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`include_shared` integer DEFAULT false NOT NULL,
	`phase` text NOT NULL,
	`cursor` text,
	`counts` text DEFAULT '{}' NOT NULL,
	`summary` text,
	`error` text,
	`started_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "import_jobs_status_check" CHECK("import_jobs"."status" in ('running', 'paused', 'completed', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `import_jobs_user_started_idx` ON `import_jobs` (`user_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `import_jobs_one_running_idx` ON `import_jobs` (`user_id`) WHERE "import_jobs"."status" = 'running';--> statement-breakpoint
CREATE TABLE `list_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`list_id` text NOT NULL,
	`invited_email` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`expires_at` text NOT NULL,
	`revoked_at` text,
	`accepted_at` text,
	`accepted_by` text,
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invited_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`accepted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "list_invites_role_check" CHECK("list_invites"."role" in ('editor', 'viewer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `list_invites_token_hash_idx` ON `list_invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `list_invites_list_idx` ON `list_invites` (`list_id`);--> statement-breakpoint
CREATE INDEX `list_invites_email_idx` ON `list_invites` (`invited_email`);--> statement-breakpoint
CREATE TABLE `list_members` (
	`list_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`list_id`, `user_id`),
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "list_members_role_check" CHECK("list_members"."role" in ('owner', 'editor', 'viewer'))
);
--> statement-breakpoint
CREATE INDEX `list_members_user_idx` ON `list_members` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `list_members_one_owner_idx` ON `list_members` (`list_id`) WHERE "list_members"."role" = 'owner';--> statement-breakpoint
CREATE TABLE `lists` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`name` text NOT NULL,
	`sort_key` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`imported_from_shared` integer DEFAULT false NOT NULL,
	`graph_list_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "lists_name_length_check" CHECK(length("lists"."name") between 1 and 200),
	CONSTRAINT "lists_sort_key_length_check" CHECK(length("lists"."sort_key") between 1 and 255)
);
--> statement-breakpoint
CREATE INDEX `lists_owner_sort_idx` ON `lists` (`owner_user_id`,`sort_key`);--> statement-breakpoint
CREATE TABLE `my_day` (
	`user_id` text NOT NULL,
	`task_id` text NOT NULL,
	`day` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `task_id`, `day`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `my_day_user_day_idx` ON `my_day` (`user_id`,`day`);--> statement-breakpoint
CREATE TABLE `task_linked_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`application_name` text,
	`display_name` text,
	`url` text NOT NULL,
	`graph_linked_resource_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_linked_resources_task_idx` ON `task_linked_resources` (`task_id`);--> statement-breakpoint
CREATE TABLE `task_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`title` text NOT NULL,
	`is_completed` integer DEFAULT false NOT NULL,
	`sort_key` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`graph_checklist_item_id` text,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "task_steps_title_length_check" CHECK(length("task_steps"."title") between 1 and 500),
	CONSTRAINT "task_steps_sort_key_length_check" CHECK(length("task_steps"."sort_key") between 1 and 255)
);
--> statement-breakpoint
CREATE INDEX `task_steps_task_idx` ON `task_steps` (`task_id`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`list_id` text NOT NULL,
	`title` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`due_at` text,
	`due_time_zone` text,
	`start_at` text,
	`reminder_at` text,
	`importance` text DEFAULT 'normal' NOT NULL,
	`completed_at` text,
	`completed_by` text,
	`recurrence_raw` text,
	`recurrence_rule` text,
	`recurrence_time_zone` text,
	`recurrence_import_status` text DEFAULT 'none' NOT NULL,
	`series_id` text,
	`occurrence_due_at` text,
	`sort_key` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`graph_task_id` text,
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`completed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tasks_title_length_check" CHECK(length("tasks"."title") between 1 and 1000),
	CONSTRAINT "tasks_notes_length_check" CHECK(length("tasks"."notes") <= 100000),
	CONSTRAINT "tasks_importance_check" CHECK("tasks"."importance" in ('low', 'normal', 'high')),
	CONSTRAINT "tasks_recurrence_import_status_check" CHECK("tasks"."recurrence_import_status" in ('none', 'ok', 'unsupported')),
	CONSTRAINT "tasks_sort_key_length_check" CHECK(length("tasks"."sort_key") between 1 and 255)
);
--> statement-breakpoint
CREATE INDEX `tasks_list_completed_idx` ON `tasks` (`list_id`,`completed_at`);--> statement-breakpoint
CREATE INDEX `tasks_list_sort_idx` ON `tasks` (`list_id`,`sort_key`);--> statement-breakpoint
CREATE INDEX `tasks_completed_idx` ON `tasks` (`completed_at`);--> statement-breakpoint
CREATE INDEX `tasks_series_idx` ON `tasks` (`series_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_series_occurrence_idx` ON `tasks` (`series_id`,`occurrence_due_at`) WHERE "tasks"."series_id" is not null;--> statement-breakpoint
CREATE TABLE `user_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`time_zone` text DEFAULT 'UTC' NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`first_day_of_week` integer DEFAULT 0 NOT NULL,
	`default_list_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`default_list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "user_settings_theme_check" CHECK("user_settings"."theme" in ('light', 'dark', 'system'))
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`entra_tid` text NOT NULL,
	`entra_oid` text NOT NULL,
	`email` text,
	`display_name` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`last_seen_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_entra_identity_idx` ON `users` (`entra_tid`,`entra_oid`);--> statement-breakpoint
CREATE INDEX `users_email_idx` ON `users` (`email`);