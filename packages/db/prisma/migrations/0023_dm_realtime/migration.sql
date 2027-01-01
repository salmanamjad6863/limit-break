-- DMs over Supabase Realtime, the same way guild chat works (0013). The API stays the only writer; these
-- policies only let the two people in a thread LISTEN to it. Realtime checks RLS as the subscriber, so
-- "Conversation" needs a policy too for the sub-select to see the thread.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    -- only what the policy below needs: the read markers (when the other person last opened the thread) stay private
    REVOKE SELECT ON "Conversation" FROM authenticated;
    GRANT SELECT ("id", "userA", "userB") ON "Conversation" TO authenticated;
    GRANT SELECT ON "Message" TO authenticated;
  END IF;
END $$;

DROP POLICY IF EXISTS conversation_select_own ON "Conversation";
CREATE POLICY conversation_select_own ON "Conversation" FOR SELECT TO authenticated
USING ("userA" = auth.uid() OR "userB" = auth.uid());

-- held and hidden messages stay visible to their sender only. Blocks aren't part of the policy: blocking ends the
-- mutual follow, so the API accepts no new messages for the pair
DROP POLICY IF EXISTS messages_select ON "Message";
CREATE POLICY messages_select ON "Message" FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM "Conversation" c WHERE c."id" = "Message"."conversationId" AND (c."userA" = auth.uid() OR c."userB" = auth.uid()))
  AND ("status" = 'visible' OR "senderId" = auth.uid())
);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE "Message";
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
