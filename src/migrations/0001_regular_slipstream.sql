PRAGMA foreign_keys=OFF;--> statement-breakpoint
UPDATE `list_invites` SET `role` = 'editor' WHERE `role` = 'viewer';--> statement-breakpoint
UPDATE `list_members` SET `role` = 'editor' WHERE `role` = 'viewer';--> statement-breakpoint
CREATE TABLE `__new_list_invites` (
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
	CONSTRAINT "list_invites_role_check" CHECK("__new_list_invites"."role" = 'editor')
);
--> statement-breakpoint
INSERT INTO `__new_list_invites`("id", "list_id", "invited_email", "role", "token_hash", "invited_by", "created_at", "expires_at", "revoked_at", "accepted_at", "accepted_by") SELECT "id", "list_id", "invited_email", "role", "token_hash", "invited_by", "created_at", "expires_at", "revoked_at", "accepted_at", "accepted_by" FROM `list_invites`;--> statement-breakpoint
DROP TABLE `list_invites`;--> statement-breakpoint
ALTER TABLE `__new_list_invites` RENAME TO `list_invites`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `list_invites_token_hash_idx` ON `list_invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `list_invites_list_idx` ON `list_invites` (`list_id`);--> statement-breakpoint
CREATE INDEX `list_invites_email_idx` ON `list_invites` (`invited_email`);--> statement-breakpoint
CREATE TABLE `__new_list_members` (
	`list_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`list_id`, `user_id`),
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "list_members_role_check" CHECK("__new_list_members"."role" in ('owner', 'editor'))
);
--> statement-breakpoint
INSERT INTO `__new_list_members`("list_id", "user_id", "role", "joined_at") SELECT "list_id", "user_id", "role", "joined_at" FROM `list_members`;--> statement-breakpoint
DROP TABLE `list_members`;--> statement-breakpoint
ALTER TABLE `__new_list_members` RENAME TO `list_members`;--> statement-breakpoint
CREATE INDEX `list_members_user_idx` ON `list_members` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `list_members_one_owner_idx` ON `list_members` (`list_id`) WHERE "list_members"."role" = 'owner';