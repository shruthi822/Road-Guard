-- Keep the original audited lifecycle triggers; remove duplicate replacement triggers.
DROP TRIGGER IF EXISTS complaint_initial_history ON public.complaints;
DROP TRIGGER IF EXISTS complaint_status_history ON public.complaints;
DROP TRIGGER IF EXISTS complaint_status_notification ON public.complaints;
DROP TRIGGER IF EXISTS feedback_apply_complaint_status ON public.feedback;
DROP FUNCTION IF EXISTS public.audit_new_complaint();
DROP FUNCTION IF EXISTS public.audit_complaint_status_change();
DROP FUNCTION IF EXISTS public.apply_citizen_feedback_status();
DROP FUNCTION IF EXISTS public.notify_complaint_owner_on_status_change();

-- Original BEFORE triggers already create history and status notifications on
-- complaint insert/update, and update complaint status after citizen feedback.
-- Keep those single authoritative triggers.
