import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Sparkles, Trash2 } from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { PracticeQuizPanel } from './PracticeQuizPanel';
import { StudyNotesTools } from './StudyNotesTools';

export function StudyCompanion() {
  const { api, lang, t, showToast } = useCohort();
  const [decks, setDecks] = useState([]);
  const [activeDeck, setActiveDeck] = useState(null);
  const [cards, setCards] = useState([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [title, setTitle] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [count, setCount] = useState(12);
  const [loading, setLoading] = useState(false);

  const refreshDecks = useCallback(async () => { try { setDecks(await api.flashcardDecks()); } catch { setDecks([]); } }, [api]);
  useEffect(() => { refreshDecks(); }, [refreshDecks]);

  const openDeck = async (id) => {
    setLoading(true);
    try {
      const deck = await api.flashcardDeck(id);
      setActiveDeck(deck); setCards(deck.cards); setIndex(0); setFlipped(false);
    } catch (error) { showToast(error.message); }
    finally { setLoading(false); }
  };

  const generate = async (event) => {
    event.preventDefault();
    if (loading || sourceText.trim().length < 300) return;
    setLoading(true);
    try {
      const deck = await api.generateFlashcardDeck({
        title: title.trim() || t('My study set', 'مجموعة دراسية'),
        sourceText: sourceText.trim(), count, language: lang === 'ar' ? 'ar' : 'auto',
      });
      setTitle(''); setSourceText('');
      setDecks((items) => [{ ...deck, card_count: deck.cards.length, known_count: 0 }, ...items]);
      setActiveDeck(deck); setCards(deck.cards); setIndex(0); setFlipped(false);
      showToast(t('Flashcards generated and saved.', 'تم إنشاء البطاقات وحفظها.'));
    } catch (error) { showToast(error.message); }
    finally { setLoading(false); }
  };

  const review = async (state) => {
    const card = cards[index];
    if (!card || loading) return;
    setLoading(true);
    try {
      const updated = await api.reviewFlashcard(card.id, state);
      setCards((items) => items.map((item) => item.id === updated.id ? updated : item));
      const knownDelta = (updated.review_state === 'known' ? 1 : 0) - (card.review_state === 'known' ? 1 : 0);
      setDecks((items) => items.map((deck) => deck.id === activeDeck.id
        ? { ...deck, known_count: Math.max(0, (deck.known_count || 0) + knownDelta) }
        : deck));
      setFlipped(false); setIndex((value) => Math.min(value + 1, cards.length - 1));
    } catch (error) { showToast(error.message); }
    finally { setLoading(false); }
  };

  const removeDeck = async () => {
    if (!activeDeck || loading) return;
    setLoading(true);
    try {
      await api.deleteFlashcardDeck(activeDeck.id);
      setActiveDeck(null); setCards([]); await refreshDecks();
      showToast(t('Study set deleted.', 'تم حذف المجموعة الدراسية.'));
    } catch (error) { showToast(error.message); }
    finally { setLoading(false); }
  };

  const card = cards[index];
  const known = cards.filter((item) => item.review_state === 'known').length;

  return (
    <div className="space-y-4"><StudyNotesTools />
    <section className="rounded-2xl border border-[#E9DBA9] bg-[#FFFDF4] p-4 sm:p-5 space-y-4" aria-labelledby="study-companion-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
          <h3 id="study-companion-title" className="text-sm font-extrabold text-[#302521]">{t('Saved flashcard decks', 'مجموعات البطاقات المحفوظة')}</h3>
        </div>
        <span className="text-[11px] text-[#6E645D]">{decks.length} {t('study sets', 'مجموعات')}</span>
      </div>
      {activeDeck ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><strong className="text-sm text-[#302521]">{activeDeck.title}</strong>
              <p className="text-[11px] text-[#6E645D]">{t('Card', 'بطاقة')} {index + 1} / {cards.length} · {known} {t('known', 'متقنة')}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setActiveDeck(null); setCards([]); }} className="rounded-lg border border-[#E5DCCF] bg-white px-3 py-1.5 text-xs font-semibold">{t('All decks', 'كل المجموعات')}</button>
              <button type="button" onClick={removeDeck} disabled={loading} aria-label={t('Delete deck', 'حذف المجموعة')} className="rounded-lg border border-[#E5DCCF] bg-white p-2 text-[#9E1C0E] disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          {card ? <>
            <button type="button" onClick={() => setFlipped((value) => !value)} aria-label={flipped ? t('Show question', 'عرض السؤال') : t('Reveal answer', 'إظهار الإجابة')} className="min-h-44 w-full rounded-2xl border border-[#E5DCCF] bg-white p-6 text-start shadow-sm">
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#B81104]">{flipped ? t('Answer', 'الإجابة') : t('Question', 'السؤال')} · {t('Tap to flip', 'اضغط للقلب')}</span>
              <span className="mt-3 block text-base font-semibold leading-relaxed text-[#302521]" dir="auto">{flipped ? card.back : card.front}</span>
            </button>
            <div className="flex items-center justify-between gap-2">
              <button type="button" disabled={index === 0} onClick={() => { setIndex((value) => value - 1); setFlipped(false); }} className="rounded-lg border border-[#E5DCCF] bg-white p-2 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
              <span className="text-xs font-semibold text-[#6E645D]">{card.review_state === 'known' ? t('Known', 'متقنة') : card.review_state === 'learning' ? t('Keep practising', 'تحتاج مراجعة') : t('Not reviewed', 'لم تراجع')}</span>
              <button type="button" disabled={index >= cards.length - 1} onClick={() => { setIndex((value) => value + 1); setFlipped(false); }} className="rounded-lg border border-[#E5DCCF] bg-white p-2 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            </div>
            {flipped ? <div className="flex flex-wrap gap-2">
              <button type="button" disabled={loading} onClick={() => review('learning')} className="flex-1 rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs font-bold">{t('Need more practice', 'أحتاج إلى مراجعة')}</button>
              <button type="button" disabled={loading} onClick={() => review('known')} className="flex-1 rounded-xl bg-[#B81104] px-3 py-2 text-xs font-bold text-white">{t('I know this', 'أتقنها')}</button>
            </div> : null}
            <div className="h-1.5 overflow-hidden rounded-full bg-[#EDE5D8]"><div className="h-full bg-[#B81104] transition-all" style={{ width: (cards.length ? (known / cards.length) * 100 : 0) + '%' }} /></div>
          </> : <p className="text-xs text-[#6E645D]">{t('This deck has no cards.', 'لا تحتوي هذه المجموعة على بطاقات.')}</p>}
        </div>
      ) : <>
        {decks.length ? <div className="grid gap-2 sm:grid-cols-2">
          {decks.map((deck) => <button key={deck.id} type="button" onClick={() => openDeck(deck.id)} disabled={loading} className="rounded-xl border border-[#E5DCCF] bg-white p-3 text-start hover:border-[#B81104]/50 disabled:opacity-50">
            <strong className="block text-xs text-[#302521]">{deck.title}</strong>
            <span className="mt-1 block text-[11px] text-[#6E645D]">{deck.card_count} {t('cards', 'بطاقات')} · {deck.known_count} {t('known', 'متقنة')}</span>
          </button>)}
        </div> : <p className="text-xs text-[#6E645D]">{t('No saved decks yet. Generate a set from your notes below.', 'لا توجد مجموعات محفوظة بعد. أنشئ مجموعة من ملاحظاتك أدناه.')}</p>}
        <form onSubmit={generate} className="space-y-2 border-t border-[#EFE7DA] pt-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#302521]"><Sparkles className="h-3.5 w-3.5 text-[#B81104]" />{t('Generate from your notes', 'أنشئ بطاقات من ملاحظاتك')}</div>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder={t('Study set title', 'عنوان المجموعة')} className="w-full rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs" />
          <textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} minLength={300} maxLength={15000} rows={5} dir="auto" placeholder={t('Paste course notes or a study passage (at least 300 characters). The AI will only use the text you provide.', 'الصق ملاحظات المقرر أو نصًا دراسيًا (300 حرف على الأقل). سيستخدم الذكاء الاصطناعي النص الذي تقدمه فقط.')} className="w-full resize-y rounded-xl border border-[#E5DCCF] bg-white px-3 py-2 text-xs leading-relaxed" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11px] font-semibold text-[#6E645D]">{t('Cards', 'البطاقات')}<select value={count} onChange={(event) => setCount(Number(event.target.value))} className="rounded-lg border border-[#E5DCCF] bg-white px-2 py-1">{[5,8,12,16,20].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            <span className="text-[10px] text-[#6E645D]">{sourceText.length}/15000</span>
            <button type="submit" disabled={loading || sourceText.trim().length < 300} className="inline-flex items-center gap-2 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"><Sparkles className="h-3.5 w-3.5" />{loading ? t('Generating…', 'جارٍ الإنشاء…') : t('Generate & save', 'إنشاء وحفظ')}</button>
          </div>
        </form>
      </>}
      {loading ? <p role="status" className="text-[11px] text-[#6E645D]">{t('Working…', 'جارٍ التنفيذ…')}</p> : null}
      <PracticeQuizPanel />
    </section></div>
  );
}
