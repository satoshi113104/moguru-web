'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase, configured, siteUrl } from '@/lib/supabase';
import { todayJst, timeRange, dayLabel, clock } from '@/lib/time';
import { previewPost } from '@/lib/post';
import { copyText, shareText } from '@/lib/clip';
import { useToast } from './Toast';
import StoreForm from './StoreForm';
import UrlCard from './UrlCard';
import StartFlow, { PlaceHistory } from './StartFlow';
import NotConfigured from './NotConfigured';


const Icon = {
  home: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></svg>,
  start: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>,
  add: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M12 14v5M9.5 16.5h5" /></svg>,
  set: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>,
  copy: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>,
  check: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>,
};

/* ---------- ログイン ---------- */
function Auth({ toast }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function submit(e) {
    e.preventDefault();
    setErr(''); setMsg('');
    if (!email || pw.length < 8) return setErr('メールアドレスと、8文字以上のパスワードを入れてください。');
    setBusy(true);
    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: `${window.location.origin}/owner` } });
      if (error) setErr(error.message.includes('registered') ? 'このメールアドレスはすでに登録されています。ログインしてください。' : '登録できませんでした。入力を確かめてください。');
      else if (!data.session) setMsg('確認メールを送りました。メールのリンクを開いてから、ここでログインしてください。');
      else toast('登録しました');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
      if (error) setErr('メールアドレスかパスワードが違います。');
    }
    setBusy(false);
  }

  return (
    <form className="auth" onSubmit={submit} noValidate>
      <img src="/icon-192.png" alt="" width="64" height="64" style={{ borderRadius: 16 }} />
      <h1>{mode === 'login' ? 'オーナーログイン' : 'オーナー登録'}</h1>
      <p>キッチンカーのオーナー向けの画面です。お客さんは登録しなくても、お店のURLから場所を見られます。</p>
      <div className="field"><label htmlFor="a-email">メールアドレス</label><input id="a-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div className="field"><label htmlFor="a-pw">パスワード（8文字以上）</label><input id="a-pw" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      {err && <p className="err">{err}</p>}
      {msg && <p className="note">{msg}</p>}
      <button className="btn primary" disabled={busy}>{busy ? '送信しています…' : mode === 'login' ? 'ログイン' : '登録する'}</button>
      <button type="button" className="linkbtn" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setErr(''); setMsg(''); }}>
        {mode === 'login' ? 'はじめての方はこちら（オーナー登録）' : 'すでに登録済みの方はこちら（ログイン）'}
      </button>
    </form>
  );
}

/* ---------- ホーム ---------- */
function Home({ store, session, schedules, views, go, reload, toast, url }) {
  const today = todayJst(), tomorrow = todayJst(1);
  const todaySch = schedules.find((s) => s.date === today);
  const tomorrowSch = schedules.find((s) => s.date === tomorrow);
  const [delId, setDelId] = useState(null);

  async function del(id) {
    const { error } = await supabase.from('schedules').delete().eq('id', id);
    if (error) toast('削除できませんでした'); else { toast('予定を削除しました'); reload(); }
    setDelId(null);
  }

  return (
    <>
      <div className="card">
        {session ? (
          <>
            <span className="live"><i />LIVE 出店中</span>
            <div className="big">{session.area || '出店中'}</div>
            <div className="hint num">{clock(session.started_at)}から公開中{session.end_label ? `・〜${session.end_label}` : ''}</div>
            <div className="stats">
              <div className="stat"><b className="num">{views?.views ?? 0}</b><span>今日のページ閲覧</span></div>
              <div className="stat"><b className="num">{views?.route_taps ?? 0}</b><span>ルート案内のタップ</span></div>
            </div>
            <button className="btn ghost" onClick={() => go('start')}>出店中の画面へ</button>
          </>
        ) : (
          <>
            <span className="lbl">今日の予定</span>
            {todaySch ? <><div className="big">{todaySch.area}</div><div className="hint num">{timeRange(todaySch) || '時間未定'}</div></>
              : <div className="hint">今日の予定はありません。予定がなくても出店を始められます。</div>}
            <button className="btn primary" onClick={() => go('start')}>出店の準備をする</button>
          </>
        )}
      </div>

      <span className="lbl">これからの出店予定</span>
      {schedules.length === 0 && <p className="hint">まだ予定がありません。「予定登録」から追加できます。</p>}
      {schedules.map((s) => (
        <div className="sch" key={s.id}>
          <div className="dd num">{dayLabel(s.date)}</div>
          <div className="x">{s.area}<small className="num">{timeRange(s) || '時間未定'}</small></div>
          {s.date === today && <span className={`pill ${session ? 'live2' : 'today'}`}>{session ? '出店中' : '今日'}</span>}
          {delId === s.id
            ? <button className="del" style={{ color: 'var(--red)', fontWeight: 700 }} onClick={() => del(s.id)}>削除する</button>
            : <button className="del" onClick={() => setDelId(s.id)} aria-label={`${dayLabel(s.date)}の予定を削除`}>削除</button>}
        </div>
      ))}
      <button className="btn ghost" onClick={() => go('add')}>＋ 出店予定を追加</button>

      {tomorrowSch && (
        <div className="card">
          <span className="lbl">明日の予告投稿</span>
          <p className="hint">前日の夜に投稿すると、フォロワーが予定を立てやすくなります。</p>
          <div className="row2">
            <button className="btn ghost" onClick={async () => toast((await copyText(previewPost(store, tomorrowSch, url))) ? '予告文をコピーしました' : 'コピーできませんでした')}>予告文をコピー</button>
            <button className="btn ghost" onClick={async () => { const r = await shareText(previewPost(store, tomorrowSch, url)); if (r === 'copied') toast('予告文をコピーしました'); }}>SNSアプリで共有</button>
          </div>
        </div>
      )}

      <UrlCard url={url} toast={toast} />
    </>
  );
}

/* ---------- 予定登録 ---------- */
function AddSchedule({ store, reload, go, toast }) {
  const [date, setDate] = useState(todayJst(1));
  const [s, setS] = useState('11:00');
  const [e, setE] = useState('15:00');
  const [area, setArea] = useState('');
  const [memo, setMemo] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(ev) {
    ev.preventDefault();
    if (!date || !area.trim()) return setErr('出店日とエリア名を入れてください。');
    setBusy(true);
    const { error } = await supabase.from('schedules').insert({ store_id: store.id, date, start_time: s || null, end_time: e || null, area: area.trim(), memo: memo.trim() || null });
    setBusy(false);
    if (error) return setErr('登録できませんでした。もう一度お試しください。');
    toast('予定を登録しました'); reload(); go('home');
  }

  return (
    <form className="card" onSubmit={save} noValidate>
      <div className="field"><label htmlFor="sc-date">出店日</label><input id="sc-date" type="date" value={date} min={todayJst()} onChange={(ev) => setDate(ev.target.value)} /></div>
      <div className="field"><label htmlFor="sc-s">営業時間</label><div className="two"><input id="sc-s" type="time" value={s} onChange={(ev) => setS(ev.target.value)} /><span>〜</span><input aria-label="終了時刻" type="time" value={e} onChange={(ev) => setE(ev.target.value)} /></div></div>
      <div className="field"><label htmlFor="sc-area">エリア名</label><input id="sc-area" value={area} onChange={(ev) => setArea(ev.target.value)} placeholder="例：代々木公園" maxLength={60} /><span className="hint">住所はいりません。正確な場所は、当日「出店開始」を押したときにGPSで取得します。</span></div>
      <div className="field"><label htmlFor="sc-memo">メモ（任意・自分用）</label><input id="sc-memo" value={memo} onChange={(ev) => setMemo(ev.target.value)} placeholder="例：噴水の近く" /></div>
      {err && <p className="err">{err}</p>}
      <button className="btn primary" disabled={busy}>{busy ? '登録しています…' : 'この内容で登録する'}</button>
    </form>
  );
}

/* ---------- 全体 ---------- */
export default function OwnerApp() {
  const [toastNode, toast] = useToast();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState(null);
  const [store, setStore] = useState(undefined);
  const [session, setSession] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [views, setViews] = useState(null);
  const [tab, setTab] = useState('home');

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => { setUser(data.session?.user || null); setAuthReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user || null));
    return () => sub.subscription.unsubscribe();
  }, []);

  const reload = useCallback(async () => {
    if (!user) return;
    const { data: st } = await supabase.from('stores').select('*').eq('owner_id', user.id).maybeSingle();
    setStore(st || null);
    if (!st) return;
    const [ses, sch, pv] = await Promise.all([
      supabase.from('sessions').select('*').eq('store_id', st.id).is('ended_at', null).gt('auto_close_at', new Date().toISOString()).order('started_at', { ascending: false }).limit(1),
      supabase.from('schedules').select('*').eq('store_id', st.id).gte('date', todayJst()).order('date').order('start_time').limit(20),
      supabase.from('page_views').select('views,route_taps').eq('store_id', st.id).eq('day', todayJst()).maybeSingle(),
    ]);
    setSession(ses.data?.[0] || null);
    setSchedules(sch.data || []);
    setViews(pv.data || null);
  }, [user]);

  useEffect(() => { if (user) reload(); else setStore(undefined); }, [user, reload]);
  useEffect(() => {
    if (!user) return;
    const iv = setInterval(reload, 60000);
    return () => clearInterval(iv);
  }, [user, reload]);

  if (!configured) return <NotConfigured />;
  if (!authReady) return <div className="screen" />;
  if (!user) return <div className="screen">{toastNode}<Auth toast={toast} /></div>;
  if (store === undefined) return <div className="screen"><div className="ohead"><span className="ph" /><div><h1>読み込み中…</h1></div></div></div>;

  const url = store ? `${siteUrl()}/s/${store.slug}` : '';
  const go = (t) => { setTab(t); };

  if (store === null) {
    return (
      <div className="screen">
        <div className="ohead"><span className="ph" /><div><h1>ようこそ</h1><p>Moguru オーナー</p></div></div>
        <div className="obody">
          <StoreForm uid={user.id} store={null} toast={toast} onSaved={(s) => { setStore(s); reload(); }} />
        </div>
        {toastNode}
      </div>
    );
  }

  const TABS = [['home', 'ホーム', Icon.home], ['start', '出店', Icon.start], ['add', '予定登録', Icon.add], ['settings', '設定', Icon.set]];

  return (
    <div className="screen">
      <div className="ohead">
        {store.logo_url ? <img src={store.logo_url} alt="" /> : <span className="ph" />}
        <div><h1>{store.name}</h1><p>Moguru オーナー{session ? '・出店中' : ''}</p></div>
      </div>
      <div className="obody">
        {tab === 'home' && <Home store={store} session={session} schedules={schedules} views={views} go={go} reload={reload} toast={toast} url={url} />}
        {tab === 'start' && <StartFlow store={store} session={session} schedules={schedules} views={views} reload={reload} toast={toast} url={url} />}
        {tab === 'add' && <AddSchedule store={store} reload={reload} go={go} toast={toast} />}
        {tab === 'settings' && (
          <>
            <StoreForm uid={user.id} store={store} toast={toast} onSaved={(s) => setStore(s)} />
            <PlaceHistory store={store} toast={toast} />
            <Link className="btn ghost" href={`/s/${store.slug}`} target="_blank">お客さんの画面を見る</Link>
            <button className="btn ghost" onClick={() => supabase.auth.signOut()}>ログアウト</button>
            <p className="hint">ホーム画面に追加すると、アプリのようにアイコンから開けます（Chromeのメニュー →「ホーム画面に追加」）。</p>
          </>
        )}
      </div>
      <nav className="tabbar" aria-label="オーナーメニュー">
        {TABS.map(([k, label, ic]) => (
          <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>{ic}{label}</button>
        ))}
      </nav>
      {toastNode}
    </div>
  );
}
