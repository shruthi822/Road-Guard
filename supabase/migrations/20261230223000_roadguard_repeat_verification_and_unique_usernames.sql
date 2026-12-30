-- RoadGuard iterative citizen verification and profile uniqueness.
-- A reopened complaint must be verifiable again after the next repair attempt.
ALTER TABLE public.feedback DROP CONSTRAINT IF EXISTS feedback_complaint_id_user_id_key;
CREATE INDEX IF NOT EXISTS feedback_complaint_user_created_idx
  ON public.feedback(complaint_id,user_id,created_at DESC);

-- Usernames are login identifiers and must be unique case-insensitively.
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_unique
  ON public.profiles(lower(username))
  WHERE username IS NOT NULL AND length(trim(username)) > 0;

-- Ensure a citizen can only submit feedback while the complaint is awaiting verification,
-- and only for their own complaint. Existing policy already enforces this condition.
