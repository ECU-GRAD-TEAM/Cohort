-- The trigger that stops an offering being published before its grading configuration is approved
-- looks up the approving review in public.course_grading_config_reviews. It ran with the caller's
-- rights, and only teachers and university leadership may read reviews, so the academic manager
-- who publishes offerings never saw the approval: every publish of an approved offering failed
-- with "can only be marked approved by a recorded university review". Like the other grading
-- integrity triggers, it now runs with its owner's rights. It still reads one row, by offering,
-- tenant and version, and its search_path stays empty.
alter function private.require_approved_grading_config_before_publish() security definer;
