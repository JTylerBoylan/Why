CREATE TABLE "llm_usage" (
	"day" date NOT NULL,
	"subject" text NOT NULL,
	"key_source" text NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "llm_usage_day_subject_key_source_pk" PRIMARY KEY("day","subject","key_source")
);
