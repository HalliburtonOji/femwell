import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { requireAiConsent } from "@/utils/aiConsent";
import { withTimeout } from "@/utils/safeEntity";

export async function readSkyHistory(userId, active) {
  await settingsAccount(userId);
  if (!active()) return null;
  const threads = await withTimeout(base44.entities.AdviceThreads.filter(
    { user_id: userId, topic: "horoscope" }, "-created_date", 5,
  ), 5000, "Earlier answers");
  if (!Array.isArray(threads) || threads.error || threads.partial || threads.failed ||
      threads.length > 5 || new Set(threads.map(thread => thread?.id)).size !== threads.length) {
    throw new Error("Earlier answers unavailable");
  }
  if (!active()) return null;
  const results = await Promise.allSettled(threads.map(async thread => {
    if (!thread?.id || thread.user_id !== userId || thread.topic !== "horoscope" ||
        thread.error || thread.ok === false || thread.success === false) throw new Error("Unverified thread");
    const messages = await withTimeout(base44.entities.AdviceMessages.filter(
      { thread_id: thread.id, user_id: userId }, "created_date", 3,
    ), 5000, "Earlier answers");
    if (!Array.isArray(messages) || messages.length !== 2 || messages.error || messages.partial ||
        messages.failed || messages[0]?.id === messages[1]?.id ||
        messages.some(message => !message?.id || message.user_id !== userId || message.thread_id !== thread.id ||
          message.error || message.ok === false || message.success === false ||
          typeof message.content !== "string" || !message.content.trim())) throw new Error("Incomplete answer");
    const question = messages.find(message => message.role === "user");
    const answer = messages.find(message => message.role === "assistant");
    if (!question || !answer) throw new Error("Incomplete answer");
    return { id: thread.id, question: question.content, answer: answer.content };
  }));
  await settingsAccount(userId);
  if (!active()) return null;
  return {
    history: results.filter(result => result.status === "fulfilled").map(result => result.value),
    partial: results.some(result => result.status === "rejected"),
  };
}

export async function askSky(userId, question, active) {
  if (!question || question.length > 2000) throw new Error("Please keep your question within 2,000 characters.");
  const verify = async () => {
    try {
      await requireAiConsent(userId, active);
    } catch (error) {
      throw new Error(error.message === "AI insights are off"
        ? "Enable AI insights in Settings to ask the sky."
        : "We couldn’t verify your AI settings. Try again.");
    }
  };
  await verify();
  if (!active()) return null;
  const response = await withTimeout(base44.functions.invoke("askStars", { user_id: userId, question }), 30000, "Ask the sky");
  await verify();
  if (!active()) return null;
  const data = response?.data || response;
  const answer = data?.answer;
  if (typeof answer !== "string" || !answer.trim() || data.ok === false || data.error || data.partial || data.failed) {
    throw new Error("No answer came through. Try again.");
  }
  const thread = data.thread_id;
  const confirmed = (message, role, content) => message?.id && message.thread_id === thread &&
    message.user_id === userId && message.role === role && message.content === content;
  const saved = data.ok === true && typeof thread === "string" && thread.trim() && confirmed(data.question_msg, "user", question) &&
    confirmed(data.answer_msg, "assistant", answer) && data.question_msg.id !== data.answer_msg.id;
  return { answer, id: saved ? thread : null };
}
