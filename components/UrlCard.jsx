'use client';

import { copyText } from '@/lib/clip';

const CopyIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>;

export default function UrlCard({ url, toast }) {
  return (
    <div className="card">
      <span className="lbl">あなたの専用URL</span>
      <div className="urlcard">
        <code>{url.replace(/^https?:\/\//, '')}</code>
        <button className="cbtn" onClick={async () => toast((await copyText(url)) ? 'URLをコピーしました' : 'コピーできませんでした。URLを長押しして選んでください')}>{CopyIcon}コピー</button>
      </div>
      <span className="hint">Instagramのプロフィールや、自分で投稿するときの本文に貼ってください。開いた人には、いつでも今日の場所が表示されます。</span>
    </div>
  );
}

