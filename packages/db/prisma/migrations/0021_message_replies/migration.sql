-- Instagram-style replies: a chat message may quote an earlier message in the same guild / conversation.
ALTER TABLE "GuildMessage" ADD COLUMN "replyToId" UUID;
CREATE INDEX "GuildMessage_replyToId_idx" ON "GuildMessage"("replyToId");
ALTER TABLE "GuildMessage" ADD CONSTRAINT "GuildMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "GuildMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Message" ADD COLUMN "replyToId" UUID;
CREATE INDEX "Message_replyToId_idx" ON "Message"("replyToId");
ALTER TABLE "Message" ADD CONSTRAINT "Message_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;
