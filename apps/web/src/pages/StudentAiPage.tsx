import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ChatAttachmentView,
  ModernChatInput,
  type ChatAttachment,
} from "../components/ChatMediaComposer.tsx";
import { Icon } from "../components/Icons.tsx";
import { SegmentedPillSelector } from "../components/InteractiveSelectors.tsx";
import { useApi } from "../lib/ApiContext.tsx";
import { useLanguage } from "../lib/i18n.tsx";
import { supabase } from "../lib/supabase.ts";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  limitations?: string[];
  sources?: string[];
  attachments?: ChatAttachment[];
  edited?: boolean;
};

type AiConversation = {
  id: string;
  title: string;
  updatedAt: string;
  messages: Message[];
};

const starters = [
  "Explain a difficult topic",
  "Create a quick practice quiz",
  "Help me plan my study week",
  "Explain a university procedure",
  "Check my degree progress",
  "Show my graduation audit",
  "What is my academic standing?",
  "Show my enrollment summary",
  "Show my exam schedule",
  "Show my course resources",
  "Show my assessment results",
  "Show important academic dates",
  "Show my support requests",
  "Show my weekly timetable",
  "Show my appointments",
  "Show my notifications",
  "Show my emergency alerts",
  "Show university events",
  "Show my event registrations",
  "Show my announcements",
  "Show lost and found items",
  "Show my surveys",
];


export function StudentAiPage() {
  const api = useApi();
  const { t } = useLanguage();
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>("");
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [memoryEnabled, setMemoryEnabled] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState("{}");
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [language, setLanguage] = useState<"auto" | "en" | "ar">("auto");
  const [busy, setBusy] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [error, setError] = useState("");
  const [studyTopic, setStudyTopic] = useState("");
  const [quizCount, setQuizCount] = useState("10");

  // Edit & mobile long-press states for sent messages
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [longPressedMsgId, setLongPressedMsgId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const activeConversation = conversations.find((c) => c.id === activeConvId);
  const messages = activeConversation?.messages ?? [];

  useEffect(() => {
    let cancelled = false;
    void Promise.all([api.listAiConversations(), api.getAiMemory()]).then(async ([items, memory]) => {
      const details = await Promise.all(items.map((item) => api.getAiConversation(item.id)));
      if (cancelled) return;
      setConversations(await Promise.all(details.map(async (item) => ({
        id: item.id, title: item.title, updatedAt: new Date(item.updated_at).toLocaleString(),
        messages: await Promise.all(item.messages.map(async (message) => ({
          id: message.id, role: message.role, content: message.content, sources: message.sources, limitations: message.limitations,
          attachments: await Promise.all((message.attachments ?? []).map(async (att) => {
            const { data } = await supabase.storage.from("student-ai-attachments").createSignedUrl(att.storagePath, 3600);
            return { id: att.id, kind: att.kind, name: att.name, sizeLabel: Math.round(att.size / 1024) + " KB", url: data?.signedUrl ?? "", mimeType: att.mimeType, storagePath: att.storagePath };
          })),
        }))),
      }))));
      setActiveConvId(details[0]?.id ?? "");
      setMemoryEnabled(memory.enabled);
      setMemoryDraft(JSON.stringify(memory.memory, null, 2));
    }).catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load saved conversations."); })
      .finally(() => { if (!cancelled) setLoadingConversations(false); });
    return () => { cancelled = true; };
  }, [api]);

  function updateActiveMessages(updater: (current: Message[]) => Message[], nextTitle?: string) {
    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id !== activeConversation.id) return conv;
        const updatedMsgs = updater(conv.messages);
        return {
          ...conv,
          title: nextTitle ?? conv.title,
          updatedAt: t("Just now", "الآن"),
          messages: updatedMsgs,
        };
      }),
    );
  }

  function handleNewConversation() {
    setActiveConvId(""); setDraft(""); setAttachments([]); setError("");
  }

  function handleDeleteConversation(id: string) {
    void api.deleteAiConversation(id).then(() => {
      setConversations((prev) => prev.filter((item) => item.id !== id));
      if (activeConvId === id) setActiveConvId("");
    }).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not delete conversation."));
  }


  async function send(text = draft) {
    const message = text.trim() || attachments.map((item) => item.name).join(", ");
    if (!message || busy) return;
    setDraft(""); setBusy(true); setError("");
    try {
      if (attachments.length > 5) throw new Error("You can attach up to 5 files per message.");
      const allowedMimeTypes = new Set([
        "application/pdf", "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/plain", "text/csv", "image/jpeg", "image/png", "image/webp", "image/gif",
        "audio/webm", "audio/ogg", "audio/mpeg", "audio/wav", "audio/mp4",
      ]);
      for (const item of attachments) {
        if (item.file && (!allowedMimeTypes.has(item.file.type) || item.file.size <= 0 || item.file.size > 20 * 1024 * 1024)) {
          throw new Error(item.file.name + " has an unsupported type or exceeds the 20 MB limit.");
        }
      }
      let conversationId = activeConversation?.id;
      if (!conversationId) {
        const created = await api.createAiConversation();
        conversationId = created.id;
      }
      const uploaded = await Promise.all(attachments.filter((item) => item.file || item.kind === "voice").map(async (item) => {
        const file = item.file ?? new File([await (await fetch(item.url)).blob()], item.name, { type: "audio/wav" });
        if (file.size > 20 * 1024 * 1024) throw new Error(file.name + " exceeds the 20 MB limit.");
        const extension = file.name.includes(".") ? file.name.split(".").pop() : "bin";
        const userId = (await supabase.auth.getUser()).data.user?.id;
        if (!userId) throw new Error("Sign in to upload attachments.");
        const storagePath = userId + "/" + conversationId + "/" + crypto.randomUUID() + "." + extension;
        const { error: uploadError } = await supabase.storage.from("student-ai-attachments").upload(storagePath, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (uploadError) throw uploadError;
        return { id: item.id, kind: item.kind as "image" | "file" | "voice", name: file.name, mimeType: file.type || "application/octet-stream", size: file.size, storagePath };
      }));
      setStreamingAnswer("");
      const result = await api.streamStudentAssistant(
        { conversationId, message, language, attachments: uploaded },
        (delta) => setStreamingAnswer((current) => current + delta),
      );
      const saved = await api.getAiConversation(result.conversationId || conversationId);
      const conversation: AiConversation = {
        id: saved.id, title: saved.title, updatedAt: new Date(saved.updated_at).toLocaleString(),
        messages: await Promise.all(saved.messages.map(async (item) => ({
          id: item.id, role: item.role, content: item.content, sources: item.sources, limitations: item.limitations,
          attachments: await Promise.all((item.attachments ?? []).map(async (att) => {
            const { data } = await supabase.storage.from("student-ai-attachments").createSignedUrl(att.storagePath, 3600);
            return { id: att.id, kind: att.kind, name: att.name, sizeLabel: Math.round(att.size / 1024) + " KB", url: data?.signedUrl ?? "", mimeType: att.mimeType, storagePath: att.storagePath };
          })),
        }))),
      };
      setConversations((prev) => [conversation, ...prev.filter((item) => item.id !== conversation.id)]);
      setActiveConvId(conversation.id);
      setAttachments([]);
      setStreamingAnswer("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The assistant is unavailable. Please try again."); }
    finally { setBusy(false); setStreamingAnswer(""); }
  }


  function handleStartEdit(msg: Message) {
    setEditingMsgId(msg.id);
    setEditingText(msg.content);
  }

  function handleSaveEdit(msgId: string) {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    updateActiveMessages((current) =>
      current.map((m) => (m.id === msgId ? { ...m, content: trimmed, edited: true } : m)),
    );
    setEditingMsgId(null);
    setEditingText("");
  }

  function handleTouchStart(msgId: string) {
    longPressTimerRef.current = window.setTimeout(() => {
      setLongPressedMsgId((current) => (current === msgId ? null : msgId));
    }, 450);
  }

  function handleTouchEnd() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    void send();
  }

  return (
    <div className="student-ai-page uf-ai-studio" aria-label="AI Assistant">
      <div className="uf-ai-header">
        <div>
          <p className="uf-kicker">
            {t("UNIFLOW / AI ACADEMIC ASSISTANT", "بوابة الجامعة · المساعد الأكاديمي الذكي")}
          </p>
          <h1>{t("AI Assistant", "المساعد الذكي")}</h1>
          <p className="uf-ai-subtitle">
            {t(
              "Academic help, lecture summaries, quizzes, and guidance with file, image, poll & voice support.",
              "مساعدة أكاديمية، تلخيص محاضرات، اختبارات تدريبية، ودعم كامل للملفات والصور والتسجيل الصوتي.",
            )}
          </p>
        </div>
        <div className="uf-ai-controls">
          <SegmentedPillSelector
            ariaLabel={t("AI Response Language", "لغة رد المساعد الذكي")}
            value={language}
            onChange={setLanguage}
            options={[
              { value: "auto", enLabel: "Auto", arLabel: "تلقائي" },
              { value: "en", enLabel: "English", arLabel: "English" },
              { value: "ar", enLabel: "العربية", arLabel: "العربية" },
            ]}
          />
          <label className="sr-only-input">
            Language{" "}
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value as typeof language)}
            >
              <option value="auto">Automatic</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </label>
        </div>
      </div>

      <div className="uf-ai-memory-controls">
        <label><input type="checkbox" checked={memoryEnabled} onChange={(event) => setMemoryEnabled(event.target.checked)} /> {t("Enable assistant memory", "تفعيل ذاكرة المساعد")}</label>
        <textarea rows={3} value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} aria-label={t("Assistant memory JSON", "ذاكرة المساعد")} />
        <button type="button" disabled={memoryBusy} onClick={() => {
          setMemoryBusy(true);
          try { const memory = JSON.parse(memoryDraft || "{}") as Record<string, unknown>;
            void api.saveAiMemory({ enabled: memoryEnabled, memory }).then(() => setError(""))
              .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not save memory."))
              .finally(() => setMemoryBusy(false));
          } catch { setError(t("Memory must be valid JSON.", "يجب أن تكون الذاكرة بصيغة JSON صحيحة.")); setMemoryBusy(false); }
        }}>{memoryBusy ? t("Saving…", "جارٍ الحفظ…") : t("Save memory settings", "حفظ إعدادات الذاكرة")}</button>
      </div>
      <div className="uf-ai-workspace-grid">
        {/* Conversations Management Sidebar */}
        <div
          className="uf-ai-conv-sidebar"
          role="region"
          aria-label={t("Conversations history", "سجل المحادثات")}
        >
          <div className="uf-ai-conv-top">
            <span className="uf-kicker">{t("CONVERSATIONS", "المحادثات")}</span>
            <button
              type="button"
              className="uf-new-conv-btn"
              onClick={handleNewConversation}
            >
              <Icon name="plus" size={15} />
              <span>{t("New chat", "محادثة جديدة")}</span>
            </button>
          </div>
          {loadingConversations && <p role="status">{t("Loading saved chats…", "جارٍ تحميل المحادثات…")}</p>}
          <ul className="uf-ai-conv-list" aria-label="Saved conversations">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConversation.id;
              return (
                <li
                  key={conv.id}
                  className={isActive ? "uf-ai-conv-item active" : "uf-ai-conv-item"}
                >
                  <button
                    type="button"
                    className="uf-ai-conv-select"
                    onClick={() => setActiveConvId(conv.id)}
                  >
                    <Icon name="chat" size={15} />
                    <div className="uf-ai-conv-text">
                      <strong>{conv.title}</strong>
                      <small>{conv.updatedAt}</small>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="uf-ai-conv-delete button-secondary"
                    aria-label={`Delete conversation ${conv.title}`}
                    onClick={() => handleDeleteConversation(conv.id)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Main Chat Area */}
        <div className="uf-ai-main-pane">
          <section aria-live="polite" className="uf-ai-feed">
            {messages.map((message) => {
              const isUser = message.role === "user";
              const isEditing = editingMsgId === message.id;
              const isLongPressed = longPressedMsgId === message.id;

              return (
                <article
                  key={message.id}
                  data-role={message.role}
                  className={[
                    "uf-ai-message-card",
                    isLongPressed ? "mobile-actions-visible" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onTouchStart={isUser ? () => handleTouchStart(message.id) : undefined}
                  onTouchEnd={isUser ? handleTouchEnd : undefined}
                >
                  <div className="uf-ai-message-meta">
                    <span className="uf-ai-avatar" aria-hidden="true">
                      <Icon name={isUser ? "user" : "spark"} size={14} />
                    </span>
                    <strong>
                      {isUser ? t("You", "أنت") : t("Cohort assistant", "المساعد الذكي")}
                    </strong>
                    {message.edited && (
                      <small className="uf-edited-tag">{t("(edited)", "(معدلة)")}</small>
                    )}

                    {isUser && !isEditing && (
                      <div
                        className="uf-msg-hover-actions"
                        role="group"
                        aria-label={t("Message actions", "إجراءات الرسالة")}
                      >
                        <button
                          type="button"
                          className="uf-msg-action-btn"
                          aria-label={t("Resend message", "إعادة إرسال الرسالة")}
                          title={t("Resend", "إعادة إرسال")}
                          disabled={busy}
                          onClick={() => void send(message.content)}
                        >
                          <Icon name="refresh" size={13} />
                        </button>
                        <button
                          type="button"
                          className="uf-msg-action-btn"
                          aria-label={t("Edit message", "تعديل الرسالة")}
                          title={t("Edit", "تعديل")}
                          onClick={() => handleStartEdit(message)}
                        >
                          <Icon name="edit" size={13} />
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="uf-msg-inline-edit">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        aria-label={t("Edit message text", "نص تعديل الرسالة")}
                      />
                      <div className="uf-msg-inline-edit-btns">
                        <button type="button" onClick={() => handleSaveEdit(message.id)}>
                          {t("Save", "حفظ")}
                        </button>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() => setEditingMsgId(null)}
                        >
                          {t("Cancel", "إلغاء")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p dir="auto">{message.content}</p>
                  )}

                  <ChatAttachmentView attachments={message.attachments} />
                  {message.sources && message.sources.length > 0 && (
                    <div className="uf-ai-source-list" aria-label={t("Sources", "المصادر")}>
                      <strong>{t("Sources", "المصادر")}</strong>
                      <ul>{message.sources.map((source, i) => <li key={`${message.id}-source-${i}`}>{source}</li>)}</ul>
                    </div>
                  )}
                  {message.limitations?.map((limitation, i) => (
                    <small key={i}>{limitation}</small>
                  ))}
                </article>
              );
            })}
            {busy && (streamingAnswer ? <article data-role="assistant" className="uf-ai-message-card" aria-live="polite"><div className="uf-ai-message-meta"><strong>{t("Cohort assistant", "المساعد الذكي")}</strong><small>{t("Streaming…", "جارٍ الرد…")}</small></div><p dir="auto">{streamingAnswer}</p></article> : <p role="status">{t("Thinking…", "Thinking…")}</p>)}
            {error && <p role="alert">{error}</p>}
          </section>

          <section className="uf-study-tools" aria-labelledby="study-tools-title">
            <div className="uf-study-tools-heading"><div><span className="uf-kicker">{t("ACTIVE LEARNING", "التعلّم النشط")}</span><h2 id="study-tools-title">{t("Study tools", "أدوات المذاكرة")}</h2><p>{t("Turn your course materials into focused study sessions.", "حوّل موادك الدراسية إلى جلسات مذاكرة مركّزة.")}</p></div></div>
            <label className="uf-study-topic">{t("Topic or course (optional)", "الموضوع أو المقرر (اختياري)")}<input value={studyTopic} onChange={(event) => setStudyTopic(event.target.value)} placeholder={t("e.g. Database normalization", "مثال: تطبيع قواعد البيانات")} /></label>
            <div className="uf-study-tool-grid">
              <button type="button" className="button-secondary uf-study-tool" disabled={busy} onClick={() => void send("Create a structured study summary for " + (studyTopic.trim() || "the course material I have shared") + ". Prioritize attached or retrieved official course materials. Include learning objectives, key concepts, definitions, supported examples, common misconceptions and a revision checklist. Cite retrieved source markers. If material is unavailable, ask me to upload it rather than inventing course-specific content.")}><Icon name="file" size={18} /><strong>{t("Smart summary", "ملخص ذكي")}</strong><span>{t("Key ideas, definitions and revision checklist", "الأفكار الأساسية والتعريفات وقائمة المراجعة")}</span></button>
              <button type="button" className="button-secondary uf-study-tool" disabled={busy} onClick={() => void send("Create 12 active-recall flashcards for " + (studyTopic.trim() || "the course material I have shared") + ". Use concise question/answer pairs based on attached or retrieved official materials. Cite source markers when available. Do not fabricate facts; tell me if source material is missing.")}><Icon name="layers" size={18} /><strong>{t("Flashcards", "بطاقات تعليمية")}</strong><span>{t("Question-and-answer cards for active recall", "أسئلة وإجابات للاسترجاع النشط")}</span></button>
              <div className="uf-study-tool uf-study-tool-config"><Icon name="check" size={18} /><strong>{t("Practice quiz", "اختبار تدريبي")}</strong><span>{t("Test understanding with explanations", "اختبر فهمك مع شرح الإجابات")}</span><label>{t("Questions", "عدد الأسئلة")}<select value={quizCount} onChange={(event) => setQuizCount(event.target.value)}><option value="5">5</option><option value="10">10</option><option value="15">15</option><option value="20">20</option></select></label><button type="button" disabled={busy} onClick={() => void send("Create a " + quizCount + "-question practice quiz about " + (studyTopic.trim() || "the course material I have shared") + ". Mix multiple-choice, short-answer and application questions. Put the answer key and brief explanations after all questions. Base questions on attached or retrieved official materials, cite sources where available, and do not invent course-specific facts.")}>{t("Generate quiz", "إنشاء الاختبار")}</button></div>
              <button type="button" className="button-secondary uf-study-tool" disabled={busy} onClick={() => void send("Analyze my available assessment results to identify topics where I may need more practice" + (studyTopic.trim() ? " in " + studyTopic.trim() : "") + ". Use only retrieved official assessment records and course materials. Distinguish measured results from hypotheses, explain evidence for each focus area, and state clearly if records are insufficient. Finish with a prioritized practice plan.")}><Icon name="chart" size={18} /><strong>{t("Focus areas", "نقاط تحتاج تركيزًا")}</strong><span>{t("Evidence-based review priorities from your available results", "أولويات مراجعة بناءً على نتائجك المتاحة")}</span></button>
              <button type="button" className="button-secondary uf-study-tool" disabled={busy} onClick={() => void send("Build a realistic 7-day study plan" + (studyTopic.trim() ? " for " + studyTopic.trim() : " using my current courses and upcoming exams") + ". Use available course and exam records when retrieved; otherwise ask for missing schedule details. Break work into manageable sessions, include active recall and spaced review, and do not invent exam dates.")}><Icon name="calendar" size={18} /><strong>{t("7-day study plan", "خطة مذاكرة لـ7 أيام")}</strong><span>{t("A practical schedule around your courses and exams", "جدول عملي وفق مقرراتك واختباراتك")}</span></button>
            </div>
          </section>
          <section aria-label="Suggested questions" className="student-ai-suggestions">
            <p>{t("Try asking", "جرّب أن تسأل")}</p>
            {starters.map((starter) => (
              <button
                key={starter}
                type="button"
                className="button-secondary uf-starter-chip"
                disabled={busy}
                onClick={() => void send(starter)}
              >
                <Icon name="spark" size={13} />
                <span>{starter}</span>
              </button>
            ))}
          </section>

          <form onSubmit={submit} className="uf-ai-composer-form">
            <ModernChatInput
              value={draft}
              onChange={setDraft}
              onSubmit={submit}
              attachments={attachments}
              onAddAttachment={(att) => setAttachments((prev) => [...prev, att])}
              onRemoveAttachment={(id) =>
                setAttachments((prev) => prev.filter((a) => a.id !== id))
              }
              placeholder={t(
                "Ask about a course, topic, study strategy, or press + to attach…",
                "اسأل عن مقرر، موضوع علمي، أو اضغط + لإرفاق ملف أو صورة أو استطلاع...",
              )}
              inputAriaLabel="Message"
              sendButtonLabel={busy ? "Sending…" : "Send"}
              disabled={busy}
            />
          </form>

          <p className="uf-ai-disclaimer">
            {t(
              "AI guidance may be incomplete. Verify important university decisions with the relevant department. The assistant cannot change official records.",
              "إرشادات الذكاء الاصطناعي استرشادية. يرجى مراجعة القسم الأكاديمي المختص للقرارات الرسمية.",
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
