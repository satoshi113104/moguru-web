'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { configured } from '@/lib/supabase';
import { fetchOpenSessions, watchSessions } from '@/lib/data';
import { distanceM, distText, getPosition, TOKYO } from '@/lib/geo';
import { GENRES, genre } from '@/lib/genres';
import { foodPin } from '@/lib/pins';
import NotConfigured from './NotConfigured';
import { useToast } from './Toast';

// βテスト用のサンプル店舗（実在のお店ではない）。
// 正式リリースのときは、Vercelの環境変数 NEXT_PUBLIC_SHOW_SAMPLES を false にするか、下の true を false に変える
const SHOW_SAMPLES = process.env.NEXT_PUBLIC_SHOW_SAMPLES !== 'false' && true;
const SAMPLES = [
  { name: 'スパイスカレー ソラ', genre: 'curry' },
  { name: 'クレープ ミルル', genre: 'sweets' },
  { name: 'グリルバーガー HOP', genre: 'burger' },
  { name: '煮干しラーメン 一灯', genre: 'ramen' },
];
function makeSamples(base) {
  const pool = [...SAMPLES].sort(() => Math.random() - 0.5).slice(0, 3);
  return pool.map((t, i) => {
    const d = 90 + Math.random() * 190, a = (i * 2 * Math.PI) / 3 + Math.random() * 1.2; // 300m以内に収め、重ならないよう方向を散らす
    const lat = base.lat + (d * Math.cos(a)) / 111320;
    const lng = base.lng + (d * Math.sin(a)) / (111320 * Math.cos((base.lat * Math.PI) / 180));
    return { id: `demo-${i}`, demo: true, lat, lng, stores: { name: t.name, genre: t.genre, slug: null, photo_url: null, sample: true } };
  });
}

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map" /> });

export default function NearView() {
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [geo, setGeo] = useState('busy'); // busy | ok | ng
  const [sessions, setSessions] = useState(null);
  const [radius, setRadius] = useState(300); // 初期300m。0件なら自動で500m、その先はボタンで1km
  const [autoWiden, setAutoWiden] = useState(false);
  const [g, setG] = useState('all');
  const [mode, setMode] = useState('map');
  const [err, setErr] = useState('');
  const [demo, setDemo] = useState(false);
  const [toastNode, toast] = useToast();

  const load = useCallback(async () => {
    try { setSessions(await fetchOpenSessions()); setErr(''); }
    catch { setErr('通信がうまくいきませんでした。電波のよい場所で開き直してください。'); setSessions((s) => s || []); }
  }, []);

  useEffect(() => {
    if (!configured) return;
    load();
    const stop = watchSessions(load);
    getPosition().then((p) => { setMe(p); setGeo('ok'); }, () => setGeo('ng'));
    return stop;
  }, [load]);

  useEffect(() => { setDemo(SHOW_SAMPLES || new URLSearchParams(window.location.search).has('demo')); }, []);

  const base = me || TOKYO;
  const samples = useMemo(() => (demo && geo !== 'busy' ? makeSamples(base) : []), [demo, geo, base.lat, base.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (s) => (s.demo ? toast('サンプルのお店です。実在のお店ではありません') : router.push(`/s/${s.stores.slug}`));
  const list = useMemo(() => [...(sessions || []), ...samples]
    .map((s) => ({ ...s, d: distanceM(base, s) }))
    .filter((s) => s.d <= radius && (g === 'all' || s.stores.genre === g))
    .sort((a, b) => a.d - b.d), [sessions, samples, base, radius, g]);

  const loadingNow = sessions === null || geo === 'busy';
  useEffect(() => {
    if (!loadingNow && radius === 300 && list.length === 0 && g === 'all' && !autoWiden) { setAutoWiden(true); setRadius(500); }
  }, [loadingNow, radius, list.length, g, autoWiden]);

  if (!configured) return <NotConfigured />;

  const markers = list.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, title: s.stores.name, onClick: () => open(s), ...foodPin(s.stores) }));
  const loading = sessions === null || geo === 'busy';

  return (
    <div className="screen">
      <div className="nhead">
        <div className="nrow">
          <Link className="brand" href="/" style={{ fontFamily: 'var(--f-display)', fontWeight: 900, color: 'var(--orange)', textDecoration: 'none' }}>Moguru</Link>
          <h1>近くのキッチンカー</h1>
          <span className="count num">{loading ? '…' : `近くで営業中 ${list.length}件`}</span>
        </div>
        <div className="sub">
          {geo === 'ng' ? '現在地がわからないため、東京駅のまわりを表示しています。' : `現在地から半径${radius >= 1000 ? radius / 1000 + 'km' : radius + 'm'}・近い順${autoWiden && radius === 500 ? '（300m以内にないため広げました）' : ''}`}
        </div>
        {demo && <div className="sub" style={{ background: 'var(--ground)', border: '1px dashed var(--ink-3)', borderRadius: 8, padding: '6px 10px', color: 'var(--ink-2)' }}>βテスト中のため、<b>サンプルのお店</b>も表示しています（実在のお店ではありません）</div>}
        <div className="chips" role="group" aria-label="ジャンルで絞り込む">
          <button className="chip" aria-pressed={g === 'all'} onClick={() => setG('all')}>すべて</button>
          {Object.entries(GENRES).map(([k, v]) => (
            <button key={k} className="chip" aria-pressed={g === k} onClick={() => setG(k)}><i style={{ background: v.color }} />{v.short}</button>
          ))}
        </div>
        <div className="toggle" role="group" aria-label="表示の切り替え">
          <button aria-pressed={mode === 'map'} onClick={() => setMode('map')}>地図</button>
          <button aria-pressed={mode === 'list'} onClick={() => setMode('list')}>一覧</button>
        </div>
      </div>

      {mode === 'map' && !loading && (
        <MapView center={base} zoom={16} markers={markers} me={me} radius={radius} fitKey={`${radius}-${me ? 'me' : 'x'}`} />
      )}
      {mode === 'map' && loading && <div className="map" />}

      {mode === 'list' && (
        <div className="list">
          {list.map((s) => (
            <Link className="li" key={s.id} href={s.demo ? '#' : `/s/${s.stores.slug}`} onClick={(e) => { if (s.demo) { e.preventDefault(); open(s); } }}>
              <i style={{ background: genre(s.stores.genre).color }} />
              <span className="n">{s.stores.name}{s.demo && <span style={{ marginLeft: 6, fontSize: 10.5, color: 'var(--ink-2)', border: '1px dashed var(--ink-3)', borderRadius: 6, padding: '0 6px', verticalAlign: 'middle' }}>サンプル</span>}<small>{genre(s.stores.genre).short}</small></span>
              <span className="d num">{distText(s.d)}</span>
            </Link>
          ))}
        </div>
      )}

      {!loading && list.length === 0 && (
        <div className="empty" style={mode === 'map' ? { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 600, maxWidth: 520, margin: '0 auto' } : undefined}>
          <p className="note" style={{ background: 'var(--paper)' }}>{g === 'all' ? 'いま近くで出店中のお店はありません。' : 'このジャンルのお店は、いま近くに出店していません。'}</p>
          {radius < 1000 && <button className="btn ghost" onClick={() => setRadius(1000)}>範囲を1kmに広げる</button>}
        </div>
      )}
      {err && <p className="err" style={{ margin: 16 }}>{err}</p>}
      {toastNode}
    </div>
  );
}
