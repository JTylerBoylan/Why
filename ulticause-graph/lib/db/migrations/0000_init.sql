CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."edge_origin" AS ENUM('ai', 'user');--> statement-breakpoint
CREATE TYPE "public"."end_reason" AS ENUM('ulticause', 'loop', 'quit');--> statement-breakpoint
CREATE TYPE "public"."statement_origin" AS ENUM('ai', 'user', 'seed');--> statement-breakpoint
CREATE TYPE "public"."statement_status" AS ENUM('active', 'merged');--> statement-breakpoint
CREATE TYPE "public"."ulticause_kind" AS ENUM('physical_axiom', 'logical_truth', 'theological', 'unknown');--> statement-breakpoint
CREATE TABLE "edge_flags" (
	"edge_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "edges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cause_id" uuid NOT NULL,
	"effect_id" uuid NOT NULL,
	"branch" text,
	"origin" "edge_origin" NOT NULL,
	"pick_count" integer DEFAULT 0 NOT NULL,
	"proposal_count" integer DEFAULT 0 NOT NULL,
	"flag_count" integer DEFAULT 0 NOT NULL,
	"closes_cycle" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edges_cause_effect_unique" UNIQUE("cause_id","effect_id"),
	CONSTRAINT "edges_not_self" CHECK ("edges"."cause_id" <> "edges"."effect_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"start_statement_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" "end_reason"
);
--> statement-breakpoint
CREATE TABLE "statement_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"statement_id" uuid NOT NULL,
	"text" text NOT NULL,
	"embedding" vector(384),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "statements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"text" text NOT NULL,
	"embedding" vector(384),
	"domain" text,
	"frame" text,
	"is_ulticause" boolean DEFAULT false NOT NULL,
	"ulticause_kind" "ulticause_kind",
	"status" "statement_status" DEFAULT 'active' NOT NULL,
	"merged_into" uuid,
	"origin" "statement_origin" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"step" integer NOT NULL,
	"statement_id" uuid NOT NULL,
	"offered" jsonb NOT NULL,
	"chosen_edge_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "edge_flags" ADD CONSTRAINT "edge_flags_edge_id_edges_id_fk" FOREIGN KEY ("edge_id") REFERENCES "public"."edges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edge_flags" ADD CONSTRAINT "edge_flags_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edges" ADD CONSTRAINT "edges_cause_id_statements_id_fk" FOREIGN KEY ("cause_id") REFERENCES "public"."statements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edges" ADD CONSTRAINT "edges_effect_id_statements_id_fk" FOREIGN KEY ("effect_id") REFERENCES "public"."statements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_start_statement_id_statements_id_fk" FOREIGN KEY ("start_statement_id") REFERENCES "public"."statements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_aliases" ADD CONSTRAINT "statement_aliases_statement_id_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."statements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_statement_id_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."statements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_chosen_edge_id_edges_id_fk" FOREIGN KEY ("chosen_edge_id") REFERENCES "public"."edges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "edge_flags_edge_user" ON "edge_flags" USING btree ("edge_id","user_id");--> statement-breakpoint
CREATE INDEX "edges_effect" ON "edges" USING btree ("effect_id");--> statement-breakpoint
CREATE INDEX "edges_cause" ON "edges" USING btree ("cause_id");--> statement-breakpoint
CREATE INDEX "aliases_embedding_hnsw" ON "statement_aliases" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "aliases_text_lower" ON "statement_aliases" USING btree (lower("text"));--> statement-breakpoint
CREATE INDEX "aliases_statement" ON "statement_aliases" USING btree ("statement_id");--> statement-breakpoint
CREATE INDEX "statements_embedding_hnsw" ON "statements" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "statements_text_lower" ON "statements" USING btree (lower("text"));--> statement-breakpoint
CREATE INDEX "turns_session" ON "turns" USING btree ("session_id","step");