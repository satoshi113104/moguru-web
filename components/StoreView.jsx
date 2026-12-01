'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { configured } from '@/lib/supabase';
import { fetchStoreBySlug, fetchOpenSessions, fetchUpcoming, fetchLatestSession, bump, bumpViewOnce, watchSessions } from '@/lib/data';
import { distanceM, distText, routeUrl, getPosition } from '@/lib/geo';
import { todayJst, timeRange, dayLabel, clock } from '@/lib/time';
import { genre } from '@/lib/genres';
import { storePin, greyPin } from '@/lib/pins';
import NotConfigured from './NotConfigured';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map" /> });

const NEAR_SHOW_ME = 300; // これ以内なら現在地ピンも出す
const FAR_KM = 2000; // これ以上は徒歩時間ではなく距離で出す
const DAY = 24 * 3600e3;

function Logo({ store }) {
  if (store.logo_url) return <img className="logo" src={store.logo_url} alt={`${store.name}のロゴ`} />;
  return <span className="logo" style={{ background: store.brand_color }} aria-hidden="true">{store.name.slice(0, 1)}</span>;
}

function walkOrDist(m) {
  if (m >= FAR_KM) return `約${(m / 1000).toFixed(1)}km`;
  return `徒歩${Math.max(1, Math.ceil(m / 80))}分`;
}

export default function StoreView({ slug }) {
  const [store, setStore] = useState(undefined);
  const [sessions, setSessions] = useState([]);
  const [latest, setLatest] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [me, setMe] = useState(null);
  const [err, setErr] = useState('');

  const loadSessions = useCallback(async (st) => {
    try {
      const [list, last] = await Promise.all([fetchOpenSessions(), fetchLatestSession(st.id)]);
      setSessions(list); setLatest(last); setErr('');
    } catch { setErr('通信がうまくいきませんでした。電波のよい場所で開き直してください。'); }
  }, []);

  useEffect(() => {
    if (!configured) return;
    let stop = () => {};
    (async () => {
      try {
        const st = await fetchStoreBySlug(slug);
        setStore(st);
        if (!st) return;
        bumpViewOnce(slug);
        await loadSessions(st);
        setUpcoming(await fetchUpcoming(st.id));
        stop = watchSessions(() => loadSessions(st));
      } catch { setErr('通信がうまくいきませんでした。電波のよい場所で開き直してください。'); setStore(null); }
    })();
    getPosition().then(setMe, () => setMe(null));
    return () => stop();
  }, [slug, loadSessions]);

  const mine = useMemo(() => store && sessions.find((s) => s.store_id === store.id), [store, sessions]);
  const others = useMemo(() => {
    if (!store || !mine) return [];
    return sessions
      .filter((s) => s.store_id !== store.id)
      .map((s) => ({ ...s, d: distanceM(mine, s) }))
      .filter((s) => s.d <= 1000)
      .sort((a, b) => a.d - b.d);
  }, [sessions, store, mine]);

  if (!configured) return <NotConfigured />;
  const bar = (
    <div className="bar">
      <Link className="brand" href="/">Moguru</Link>
      <span className="noapp">アプリ不要・無料で見られます</span>
    </div>
  );
  if (store === undefined) return <div className="screen">{bar}<div className="map" /></div>;
  if (store === null) {
    return (
      <div className="screen">
        {bar}
        <div className="empty">
          <p className="note">{err || 'このページは見つかりませんでした。URLが正しいか、お店のプロフィールのリンクを確かめてください。'}</p>
          <Link className="btn ghost" href="/near">近くのキッチンカーを探す</Link>
        </div>
      </div>
    );
  }

  // ---- 営業状態：営業中 > 本日の営業は終了（今日終わった） > 出店準備中 > 本日の営業は終了（24時間以内） > お休み
  const now = Date.now();
  const today = todayJst();
  const lastEnd = latest && !mine ? new Date(latest.ended_at || latest.auto_close_at).getTime() : null;
  const endedRecently = lastEnd && now - lastEnd < DAY && lastEnd <= now;
  const endedToday = endedRecently && new Date(lastEnd).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }) === today;
  const todaySch = upcoming.find((s) => s.date === today && (!s.end_time || new Date(`${today}T${s.end_time.slice(0, 5)}:00+09:00`).getTime() > now));
  const nextSch = upcoming.find((s) => s.date > today) || null;
  let state = 'off';
  if (mine) state = 'open';
  else if (endedToday) state = 'ended';
  else if (todaySch) state = 'soon';
  else if (endedRecently) state = 'ended';
  const label = { open: '営業中', ended: '本日の営業は終了', soon: '出店準備中', off: 'お休み' }[state];

  const g = genre(store.genre);
  const dist = mine && me ? distanceM(me, mine) : null;
  const showMePin = dist != null && dist <= NEAR_SHOW_ME;
  const markers = [];
  if (mine) {
    markers.push({ id: 'mine', lat: mine.lat, lng: mine.lng, title: store.name, ...storePin(store) });
    others.slice(0, 20).forEach((s) => markers.push({ id: s.id, lat: s.lat, lng: s.lng, ...greyPin() }));
  }
  const ig = store.instagram ? store.instagram.replace(/^@/, '') : null;
  const igLink = ig && (
    <a className="btn ghost" href={`https://www.instagram.com/${encodeURIComponent(ig)}/`} target="_blank" rel="noopener">Instagram（@{ig}）を見る</a>
  );

  return (
    <div className="screen">
      {bar}
      {mine ? (
        // 地図の中心はキッチンカー。現在地は300m以内のときだけ出す
        <MapView center={mine} zoom={17} markers={markers} me={showMePin ? me : null}
          fitKey={`${mine.id}-${mine.lat}-${mine.lng}-${showMePin ? 'me' : ''}`} />
      ) : (
        <div className="closed">
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
          <b>{label}</b>
          <span>出店が始まると、ここに今いる場所の地図が出ます</span>
        </div>
      )}
      <div className="sheet" style={mine ? undefined : { marginTop: 0, flex: 1, borderRadius: 0, maxHeight: 'none' }}>
        {mine && <div className="grab" />}
        <div className="store">
          <Logo store={store} />
          <div className="t">
            <h1>{store.name}</h1>
            <div className="meta"><span>{g.name}</span></div>
          </div>
          <span className={`state ${state === 'open' ? 'open' : 'wait'}`}>{label}</span>
        </div>
        {store.allergy_tags?.length > 0 && (
          <div className="tags">{store.allergy_tags.map((t) => <span className="tag-al" key={t}>{t}</span>)}</div>
        )}

        {state === 'open' && (
          <>
            <dl className="kv">
              <dt>出店場所</dt><dd>{mine.area || '—'}</dd>
              <dt>営業終了</dt><dd className="num">{mine.end_label ? `${mine.end_label}まで` : '—'}</dd>
              {dist != null && <><dt>ここから</dt><dd className="num">{walkOrDist(dist)}</dd></>}
              <dt>更新</dt><dd className="num">{clock(mine.updated_at)}</dd>
            </dl>
            <a className="btn dark" style={{ background: store.brand_color }} href={routeUrl(mine.lat, mine.lng)} target="_blank" rel="noopener" onClick={() => bump(slug, 'route')}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8z" /></svg>
              ルート案内（Googleマップ）
            </a>
          </>
        )}

        {state === 'ended' && (
          <>
            <dl className="kv">
              <dt>最終出店場所</dt><dd>{latest.area || '—'}</dd>
              <dt>最終更新</dt><dd className="num">{clock(latest.updated_at)}</dd>
            </dl>
            <p className="note">本日の営業は終了しました。次回の出店場所は、お店のInstagramでお知らせしています。</p>
            {igLink}
          </>
        )}

        {state === 'soon' && (
          <>
            <dl className="kv">
              <dt>本日の予定</dt><dd className="num">{timeRange(todaySch) || '時間未定'}</dd>
              <dt>エリア</dt><dd>{todaySch.area}</dd>
            </dl>
            <p className="note">出店が始まると、今いる場所が地図に出ます。このページを開いたままにしておくと、自動で切り替わります。</p>
            {igLink}
          </>
        )}

        {state === 'off' && (
          <>
            {nextSch ? (
              <dl className="kv">
                <dt>次回の出店</dt><dd className="num">{dayLabel(nextSch.date)} {timeRange(nextSch)}</dd>
                <dt>エリア</dt><dd>{nextSch.area}</dd>
              </dl>
            ) : <p className="note">現在営業していません。出店の予定は、お店のInstagramでお知らせしています。</p>}
            {igLink}
          </>
        )}

        {mine && (
          <div className="others">
            <div className="h"><span>近くの他のキッチンカー</span><Link href="/near">周辺をすべて見る</Link></div>
            {others.length === 0 && <span className="hint">いま近くで出店中のお店はありません</span>}
            {others.slice(0, 3).map((s) => (
              <div className="orow" key={s.id}><i /><span>{s.stores.name}</span><em>{genre(s.stores.genre).short}</em><span className="num">{distText(s.d)}</span></div>
            ))}
          </div>
        )}
        {err && <p className="err">{err}</p>}
      </div>
    </div>
  );
}
