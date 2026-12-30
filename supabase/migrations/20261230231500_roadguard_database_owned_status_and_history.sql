-- Make complaint history and feedback-driven status transitions database-owned.
-- Clients may not forge history rows or directly change complaint ownership/status fields.
REVOKE UPDATE ON TABLE public.complaints FROM authenticated;
GRANT UPDATE (status, department, assignee) ON TABLE public.complaints TO authenticated;

DROP POLICY IF EXISTS history_insert_scoped ON public.complaint_history;
DROP POLICY IF EXISTS history_insert_citizen_owner ON public.complaint_history;
DROP POLICY IF EXISTS history_insert_municipal ON public.complaint_history;
REVOKE INSERT ON TABLE public.complaint_history FROM authenticated;

CREATE OR REPLACE FUNCTION public.audit_new_complaint()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.complaint_history(complaint_id,status,note,actor_id)
  VALUES (NEW.id,NEW.status,'Complaint submitted',NEW.user_id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_new_complaint() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS complaint_initial_history ON public.complaints;
CREATE TRIGGER complaint_initial_history
AFTER INSERT ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.audit_new_complaint();

CREATE OR REPLACE FUNCTION public.audit_complaint_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.complaint_history(complaint_id,status,note,actor_id)
    VALUES (NEW.id,NEW.status,'Status changed to ' || NEW.status::text,auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_complaint_status_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS complaint_status_history ON public.complaints;
CREATE TRIGGER complaint_status_history
AFTER UPDATE OF status ON public.complaints
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.audit_complaint_status_change();

CREATE OR REPLACE FUNCTION public.apply_citizen_feedback_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.complaints
  SET status = CASE WHEN NEW.outcome = 'Completely Solved' THEN 'Closed'::public.complaint_status
                    ELSE 'Reopened'::public.complaint_status END,
      updated_at = now()
  WHERE id = NEW.complaint_id AND user_id = NEW.user_id
    AND status = 'Resolved – Awaiting Citizen Verification'::public.complaint_status;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complaint is not awaiting verification for this citizen';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_citizen_feedback_status() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS feedback_apply_complaint_status ON public.feedback;
CREATE TRIGGER feedback_apply_complaint_status
AFTER INSERT ON public.feedback
FOR EACH ROW EXECUTE FUNCTION public.apply_citizen_feedback_status();
