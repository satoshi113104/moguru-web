'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import { getPosition, distanceM, distText, TOKYO } from '@/lib/geo';
import { todayJst, hm, clock } from '@/lib/time';
import { livePost } from '@/lib/post';
import { copyText, shareText } from '@/lib/clip';
import { ownerPin } from '@/lib/pins';
import UrlCard from './UrlCard';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map-mini" style={{ background: '#EEF0E6' }} /> });

const ADJUST_LIMIT = 200; // GPS位置から動かせる上限（m）
const AUTO_CLOSE_GRACE = 30 * 60e3; // 閉店予定の30分後に自動終了
const EXTEND_PROMPT = 15 * 60e3; // 閉店予定の15分前から延長を案内
const HISTORY_MAX = 30;
const LAST_END_KEY = 'moguru_last_end';

const check = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;

// 閉店予定時刻（HH:MM）を日時に。今より前なら翌日扱い（日付をまたぐ営業）
function plannedEndFrom(endHm) {
  const t = new Date(`${todayJst()}T${endHm}:00+09:00`);
  if (t.getTime() <= Date.now()) t.setTime(t.getTime() + 24 * 3600e3);
  return t;
}

function readLastEnd() {
  try { return localStorage.getItem(LAST_END_KEY) || ''; } catch { return ''; }
}

// ---- 出店場所の履歴 ----
export async function fetchPlaces(storeId) {
  const { data } = await supabase.from('places').select('*').eq('store_id', storeId)
    .order('use_count', { ascending: false }).order('last_used_at', { ascending: false }).limit(HISTORY_MAX + 10);
  return data || [];
}

async function rememberPlace(storeId, places, name, pos) {
  const same = places.find((p) => p.name === name && distanceM(p, pos) <= 100);
  if (same) {
    await supabase.from('places').update({ use_count: same.use_count + 1, last_used_at: new Date().toISOString(), lat: pos.lat, lng: pos.lng }).eq('id', same.id);
  } else {
    await supabase.from('places').insert({ store_id: storeId, name, lat: pos.lat, lng: pos.lng });
  }
  // 30件を超えたら、使った回数が少なく古いものから消す
  const all = await fetchPlaces(storeId);
  const extra = all.slice(HISTORY_MAX).map((p) => p.id);
  if (extra.length) await supabase.from('places').delete().in('id', extra);
}

export function PlaceHistory({ store, toast }) {
  const [places, setPlaces] = useState(null);
  const [del, setDel] = useState(null);
  const load = useCallback(() => fetchPlaces(store.id).then(setPlaces), [store.id]);
  useEffect(() => { load(); }, [load]);
  async function remove(id) {
    const { error } = await supabase.from('places').delete().eq('id', id);
    setDel(null);
    if (error) toast('削除できませんでした'); else { toast('履歴から削除しました'); load(); }
  }
  return (
    <div className="card">
      <span className="lbl">出店場所の履歴（最大{HISTORY_MAX}件）</span>
      {places === null && <span className="hint">読み込み中…</span>}
      {places?.length === 0 && <span className="hint">まだありません。出店を始めると、使った場所がここにたまります。</span>}
      {places?.map((p) => (
        <div className="sch" key={p.id}>
          <div className="x">{p.name}<small className="num">{p.use_count}回・最終 {new Date(p.last_used_at).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric' })}</small></div>
          {del === p.id
            ? <button className="del" style={{ color: 'var(--red)', fontWeight: 700 }} onClick={() => remove(p.id)}>削除する</button>
            : <button className="del" onClick={() => setDel(p.id)} aria-label={`${p.name}を履歴から削除`}>削除</button>}
        </div>
      ))}
    </div>
  );
}

/* ---------- 位置・場所名・閉店時刻を決める流れ（出店開始／現在地へ更新） ---------- */
function Flow({ store, mode, session, schedules, onDone, onCancel, toast }) {
  const todaySch = schedules.find((s) => s.date === todayJst());
  const [step, setStep] = useState('pos');
  const [gps, setGps] = useState(null);
  const [gpsState, setGpsState] = useState('busy');
  const [center, setCenter] = useState(null);
  const [recenter, setRecenter] = useState(0);
  const [places, setPlaces] = useState([]);
  const [picked, setPicked] = useState(null);
  const [name, setName] = useState(mode === 'update' ? session?.area || '' : todaySch?.area || '');
  const [end, setEnd] = useState(() => (todaySch?.end_time ? hm(todaySch.end_time) : readLastEnd()));
  const [busy, setBusy] = useState(false);

  const acquire = useCallback(async () => {
    setGpsState('busy');
    try {
      const p = await getPosition({ timeout: 15000 });
      setGps(p); setCenter({ lat: p.lat, lng: p.lng }); setGpsState('ok'); setRecenter((n) => n + 1);
    } catch { setGpsState('ng'); }
  }, []);

  useEffect(() => { acquire(); fetchPlaces(store.id).then(setPlaces); }, [acquire, store.id]);

  // GPSが取れないときの地図の初期位置：前回の出店場所 → 履歴 → 東京駅
  const fallback = session ? { lat: session.lat, lng: session.lng } : places[0] ? { lat: places[0].lat, lng: places[0].lng } : TOKYO;
  const base = gps || fallback;
  const pos = center || base;
  const off = gps && center ? distanceM(gps, center) : 0;
  const tooFar = gps && off > ADJUST_LIMIT;

  const sorted = useMemo(() => [...places].sort((a, b) => (b.use_count - a.use_count) || (new Date(b.last_used_at) - new Date(a.last_used_at))), [places]);
  const steps = mode === 'start' ? ['pos', 'name', 'time', 'confirm'] : ['pos', 'name', 'confirm'];

  async function commit() {
    setBusy(true);
    const nm = name.trim();
    let error;
    if (mode === 'start') {
      const planned = plannedEndFrom(end);
      ({ error } = await supabase.from('sessions').insert({
        store_id: store.id, schedule_id: todaySch?.id || null,
        lat: pos.lat, lng: pos.lng, accuracy: gps?.accuracy ?? null,
        area: nm, end_label: end, planned_end_at: planned.toISOString(),
        auto_close_at: new Date(planned.getTime() + AUTO_CLOSE_GRACE).toISOString(),
      }));
      try { localStorage.setItem(LAST_END_KEY, end); } catch {}
    } else {
      ({ error } = await supabase.from('sessions').update({ lat: pos.lat, lng: pos.lng, accuracy: gps?.accuracy ?? null, area: nm, updated_at: new Date().toISOString() }).eq('id', session.id));
    }
    if (error) { setBusy(false); return toast('保存できませんでした。電波のよい場所でもう一度押してください。'); }
    await rememberPlace(store.id, places, nm, pos).catch(() => {});
    setBusy(false);
    toast(mode === 'start' ? '出店を開始しました。地図に公開されています' : '出店場所を更新しました');
    onDone();
  }

  return (
    <>
      <div className="steps" aria-hidden="true">{steps.map((s) => <span key={s} className={steps.indexOf(s) <= steps.indexOf(step) ? 'on' : ''} />)}</div>

      {step === 'pos' && (
        <div className="card">
          <span className="lbl">{mode === 'start' ? '1. 出店する位置' : '1. 今いる位置'}</span>
          <MapView className="map-mini" center={base} zoom={18} markers={[]} onMove={setCenter} fitKey={`${recenter}-${base.lat},${base.lng}`}>
            <div className="centerdot" /><div className="centerpin" />
          </MapView>
          {gpsState === 'busy' && <div className="gps busy"><span className="spin" />現在地を取得しています…</div>}
          {gpsState === 'ok' && !tooFar && <div className="gps ok">{check}地図を動かして、ピンの先をキッチンカーの位置に合わせてください（GPS精度 ±{gps.accuracy}m）</div>}
          {tooFar && <div className="gps ng">GPSの位置から{Math.round(off)}m離れています。{ADJUST_LIMIT}m以内に合わせてください。</div>}
          {gpsState === 'ng' && <div className="gps ng">現在地を取得できませんでした。地図を動かして、出店場所にピンを合わせてください。</div>}
          <div className="row2">
            <button className="btn ghost" onClick={acquire} disabled={gpsState === 'busy'}>{gps ? '現在地に戻す' : '位置を再取得'}</button>
            <button className="btn primary" disabled={gpsState === 'busy' || tooFar} onClick={() => setStep('name')}>この位置で決定</button>
          </div>
          <button className="linkbtn" onClick={onCancel}>やめる</button>
        </div>
      )}

      {step === 'name' && (
        <div className="card">
          <span className="lbl">2. 出店場所の名前</span>
          {sorted.length > 0 && <span className="hint">最近利用した場所</span>}
          {sorted.slice(0, 8).map((p) => (
            <button key={p.id} className="place" aria-pressed={picked === p.id} onClick={() => { setPicked(p.id); setName(p.name); }}>
              <span className="nm2">{p.name}<br /><small className="num">{p.use_count}回利用・ここから{distText(distanceM(p, pos))}</small></span>
            </button>
          ))}
          <div className="field"><label htmlFor="pl-name">場所名を入力</label>
            <input id="pl-name" value={name} maxLength={60} placeholder="例：浦和駅西口、イベント会場Aエリア" onChange={(e) => { setName(e.target.value); setPicked(null); }} />
            <span className="hint">お客さんの画面に「出店場所」として表示されます。</span>
          </div>
          <div className="row2">
            <button className="btn ghost" onClick={() => setStep('pos')}>戻る</button>
            <button className="btn primary" disabled={!name.trim()} onClick={() => setStep(mode === 'start' ? 'time' : 'confirm')}>次へ</button>
          </div>
        </div>
      )}

      {step === 'time' && (
        <div className="card">
          <span className="lbl">3. 閉店予定時刻（必須）</span>
          <div className="field"><label htmlFor="pl-end">閉店予定時刻</label><input id="pl-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
          <span className="hint">今より前の時刻にすると、翌日の時刻として扱います（夜営業など）。閉店予定の15分前に延長するか確認が出て、閉店予定の30分後に自動で地図から外れます。</span>
          <div className="row2">
            <button className="btn ghost" onClick={() => setStep('name')}>戻る</button>
            <button className="btn primary" disabled={!end} onClick={() => setStep('confirm')}>次へ</button>
          </div>
        </div>
      )}

      {step === 'confirm' && (
        <div className="card">
          <span className="lbl">{mode === 'start' ? '4. 内容の確認' : '3. 内容の確認'}</span>
          <dl className="kv">
            <dt>出店場所</dt><dd>{name.trim()}</dd>
            {mode === 'start' && <><dt>閉店予定</dt><dd className="num">{end}{plannedEndFrom(end).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }) !== todayJst() ? '（翌日）' : ''}</dd></>}
            <dt>位置</dt><dd>{gps ? `GPSから${Math.round(off)}m調整` : '地図で指定'}</dd>
          </dl>
          <p className="hint" style={{ margin: 0 }}>{mode === 'start' ? '押すと、この場所がお客さんの地図に公開されます。' : '押すと、お客さんの地図のピンがこの位置に移動します。'}</p>
          <div className="row2">
            <button className="btn ghost" onClick={() => setStep(mode === 'start' ? 'time' : 'name')}>戻る</button>
            <button className="btn primary" disabled={busy} onClick={commit}>{busy ? '保存しています…' : mode === 'start' ? '出店を開始する' : '更新する'}</button>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- 出店タブ ---------- */
export default function StartFlow({ store, session, schedules, views, reload, toast, url }) {
  const [mode, setMode] = useState(session ? null : 'start');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [post, setPost] = useState('');
  const [hideExtend, setHideExtend] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => { setMode(session ? null : 'start'); }, [session?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (session) setPost(livePost(store, { area: session.area, endLabel: session.end_label, url })); }, [session, store, url]);
  useEffect(() => { const iv = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(iv); }, []);

  if (mode) {
    return <Flow key={mode} store={store} mode={mode} session={session} schedules={schedules} toast={toast}
      onDone={() => { setMode(null); reload(); }} onCancel={() => setMode(session ? null : 'start')} />;
  }
  if (!session) return null;

  const planned = session.planned_end_at ? new Date(session.planned_end_at).getTime() : null;
  const now = Date.now();
  const showExtend = planned && !hideExtend && now >= planned - EXTEND_PROMPT;

  async function extend(min) {
    const p = new Date((planned > now ? planned : now) + min * 60e3);
    const { error } = await supabase.from('sessions').update({
      planned_end_at: p.toISOString(), auto_close_at: new Date(p.getTime() + AUTO_CLOSE_GRACE).toISOString(), end_label: clock(p.toISOString()),
    }).eq('id', session.id);
    if (error) return toast('延長できませんでした。もう一度お試しください。');
    try { localStorage.setItem(LAST_END_KEY, clock(p.toISOString())); } catch {}
    setHideExtend(false); toast(`閉店予定を${clock(p.toISOString())}に延長しました`); reload();
  }
  async function finish() {
    const { error } = await supabase.from('sessions').update({ ended_at: new Date().toISOString() }).eq('id', session.id);
    setConfirmEnd(false);
    if (error) toast('終了できませんでした。もう一度お試しください。'); else { toast('出店を終了しました。おつかれさまでした'); reload(); }
  }

  return (
    <>
      {showExtend && (
        <div className="confirm">
          {now < planned
            ? <>まもなく閉店予定時刻（{session.end_label}）です。延長しますか？</>
            : <>閉店予定時刻（{session.end_label}）を過ぎています。{clock(session.auto_close_at)}に自動で地図から外れます。</>}
          <div className="row2">
            <button className="btn ghost" onClick={() => extend(30)}>30分延長</button>
            <button className="btn ghost" onClick={() => extend(60)}>1時間延長</button>
          </div>
          <button className="linkbtn" onClick={() => setHideExtend(true)}>予定どおり終了する</button>
        </div>
      )}
      <div className="card">
        <span className="live"><i />LIVE 出店中</span>
        <dl className="kv">
          <dt>出店場所</dt><dd>{session.area || '—'}</dd>
          <dt>閉店予定</dt><dd className="num">{session.end_label || '—'}</dd>
          <dt>更新</dt><dd className="num">{clock(session.updated_at)}</dd>
        </dl>
        <MapView className="map-mini" center={{ lat: session.lat, lng: session.lng }} zoom={17} markers={[{ id: 'me', lat: session.lat, lng: session.lng, ...ownerPin() }]} fitKey={`${session.lat},${session.lng}`} />
        <div className="stats">
          <div className="stat"><b className="num">{views?.views ?? 0}</b><span>今日のページ閲覧</span></div>
          <div className="stat"><b className="num">{views?.route_taps ?? 0}</b><span>ルート案内のタップ</span></div>
        </div>
        <div className="row2">
          <button className="btn primary" onClick={() => setMode('update')}>現在地へ更新</button>
          <button className="btn danger" onClick={() => setConfirmEnd(true)}>出店を終了</button>
        </div>
        {confirmEnd && (
          <div className="confirm">出店を終了すると、地図からお店のピンが消えます。
            <div className="row2"><button className="btn ghost" onClick={() => setConfirmEnd(false)}>続ける</button><button className="btn primary" onClick={finish}>終了する</button></div>
          </div>
        )}
        <Link className="btn ghost" href={`/s/${store.slug}`} target="_blank">お客さんの画面で確かめる</Link>
      </div>
      <UrlCard url={url} toast={toast} />
      <div className="card">
        <span className="lbl">投稿用の文章</span>
        <div className="field"><label htmlFor="post" className="hint">自由に直してからコピーできます</label><textarea id="post" value={post} onChange={(e) => setPost(e.target.value)} /></div>
        <div className="row2">
          <button className="btn ghost" onClick={async () => toast((await copyText(post)) ? '文章をコピーしました' : 'コピーできませんでした')}>文章をコピー</button>
          <button className="btn ghost" onClick={async () => { const r = await shareText(post); if (r === 'copied') toast('文章をコピーしました。SNSアプリに貼り付けてください'); }}>SNSアプリで共有</button>
        </div>
      </div>
    </>
  );
}
