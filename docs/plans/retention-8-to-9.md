# From 8 to 9: first session, streaks, social

The code already has most of the parts we need: streak shields, local reminders, guild raids, duels and leagues.
The gaps are in how a new user reaches them and in keeping them live. The plan fixes the leaks before adding features.

## What research says (short)
- Most fitness users quit in the first 7 days. Reaching a first win fast matters more than having more features.
  First-workout completion of 40–50% or more is the benchmark.
- Push sign-up, permission prompts and long forms until **after** the first win.
- Streaks need some slack. Duolingo found freezes keep people going after a missed day.
  Users with a 7-day streak are 2.4× more likely to come back the next day.
- A late-evening "streak saver" reminder was one of Duolingo's biggest wins.
  Keep the volume low: one self-reminder a day at most.
- Group goals that everyone pools into (Strava Group Goal, our raid) feel welcoming. 1v1 races (duels) bring the rivalry.
  Both work because people get notified when something happens.
- Use local notifications for your own reminders: no server needed and more reliable. Use server push only for things other people do.

Sources: Duolingo blog (streak habit, improving the streak), Lenny's Newsletter (Duolingo streaks), RevenueCat/Adapty onboarding studies, Strava Group Challenges help, Expo notifications docs (SDK 58).

## Phase 1: First session (biggest impact)
Today a new user goes through 14 steps, then the reveal, then a forced email code. Only then do they reach Home, and nothing guides them into a first workout.

1. **Shorter Awakening, 14 → 7 steps.** Keep:
   - cold open
   - name and hero
   - goal
   - experience with location and equipment
   - schedule
   - body and health check (safety)
   - consent

   Move class, daily movement, nutrition and the assessment into **First Week quests**. Each one is a short card on Home that gives XP when done.
2. **No prefilled body values.** Today age 24, 175 cm and 75 kg are prefilled. Show empty fields so wrong numbers aren't accepted by accident.
3. **First Gate.** The reveal leads straight into a guided 5-minute first quest. It always exists, even on a rest day.
   It ends in a real celebration: XP, streak day 1, first achievement and a rank emblem preview.
4. **Account after the win.** Ask for the email code on the debrief after the first quest. SaveProgressCard was already meant to work this way.
   Ask for notification permission at the same moment, with a clear reason ("so your streak doesn't break").
5. **Safety.** Save the health-check "yes" on the server and actually use lighter intensity when it's set.
6. **Dead end.** If an answer is missing, "Some answers are missing" jumps to that step instead of offering only Back.

## Phase 2: Streaks and reminders
1. **Shields where you can see them.** Show the shield count on the Home streak chip.
   After a missed day, show a "Your shield saved your streak" moment when the user comes back.
2. **Earn shields, don't buy them.** Give +1 shield at the 7- and 30-day milestones, capped at 3.
   This keeps the rule that Essence buys looks only.
3. **Smart streak saver.**
   - Send the at-risk reminder about 2 hours after the user's usual quest time. Fall back to 21:00, and never after 22:00.
   - Cancel it as soon as the quest is done.
   - Give it its own toggle in Settings → Notifications.
4. **Push setup** (needed for Phase 3):
   - add the `expo-notifications` plugin to app.json
   - register the Expo push token (the `PushToken` table already exists) with `POST /me/push-token`
   - add a small sender that calls the Expo push API, with receipts and removal of dead tokens

## Phase 3: Make social feel alive
1. **Live progress fix.** Raids, duels and leagues only update after workouts today.
   Call `onWeeklyXp` from every XP source: quests, challenges and achievements.
2. **Raid moments.**
   - Guild chat gets system lines when the boss hits 50% and when it is cleared.
   - Home shows a live boss HP bar.
   - Monday brings a weekly result card with loot.
3. **Duels.**
   - Challenge a friend from their profile or a DM.
   - Rematch button on the result.
   - Push for: challenge received, being overtaken, result.
4. **Social push**, all through the Phase 2 sender:
   - duel invite or result
   - shield gift
   - guild raid milestone
   - reply or mention in guild chat
   - at most 3 social pushes a day

## Order and what you need to do
- Phase 1 → Phase 2 → Phase 3. Each phase is tested in the simulator, then you review it.
- **You:** add the Apple push key (APNs) in EAS, and test push on a real iPhone, because the simulator can't receive server push. Run any DB migrations.
