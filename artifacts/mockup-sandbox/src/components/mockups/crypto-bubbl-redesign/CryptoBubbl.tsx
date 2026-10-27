import { useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, Bell, Check, Clock3, Coins, RefreshCw, Send, ShieldCheck, SlidersHorizontal, TrendingUp, Wifi } from 'lucide-react';
import './_group.css';

const ranges = [100, 200, 300, 500, 1000] as const;
type Range = typeof ranges[number];
type Coin = { rank: number; name: string; symbol: string; price: number; change: number; cap: string; mark: string; tone?: string };
const coins: Coin[] = [
  { rank: 1, name: 'Bitcoin', symbol: 'BTC', price: 68421.73, change: 2.84, cap: '$1,35 трлн', mark: '₿', tone: 'gold' },
  { rank: 2, name: 'Ethereum', symbol: 'ETH', price: 3548.26, change: 1.17, cap: '$426,8 млрд', mark: '◆', tone: 'blue' },
  { rank: 3, name: 'Tether', symbol: 'USDT', price: 1.0002, change: 0.02, cap: '$112,4 млрд', mark: '₮' },
  { rank: 4, name: 'BNB', symbol: 'BNB', price: 592.14, change: -0.83, cap: '$87,1 млрд', mark: 'B', tone: 'gold' },
  { rank: 5, name: 'Solana', symbol: 'SOL', price: 176.38, change: 5.26, cap: '$78,6 млрд', mark: 'S', tone: 'blue' },
  { rank: 6, name: 'XRP', symbol: 'XRP', price: 0.6241, change: -1.42, cap: '$34,2 млрд', mark: 'X' },
  { rank: 7, name: 'USD Coin', symbol: 'USDC', price: 1.0001, change: 0.01, cap: '$32,8 млрд', mark: '$', tone: 'blue' },
];
const signals = [
  { symbol: 'SOL', name: 'Solana', type: 'price', change: 5.26, amount: '$176,38', rank: 5, time: '14:32', sent: true },
  { symbol: 'BTC', name: 'Bitcoin', type: 'liq', change: 0, amount: '$2,84 млн', direction: 'Лонг · Binance', rank: 1, time: '14:18', sent: true },
  { symbol: 'XRP', name: 'XRP', type: 'price', change: -5.84, amount: '$0,6241', rank: 6, time: '13:56', sent: true },
];
const fmt = (n: number, maximumFractionDigits = 2) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits }).format(n);
const usd = (n: number) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 5 : 2 }).format(n);

function Change({ value }: { value: number }) {
  const up = value >= 0;
  return <span className={`cb-change ${up ? 'cb-positive' : 'cb-negative'}`}>{up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{up ? '+' : ''}{fmt(value)}%</span>;
}
function Toggle({ title, detail, value, onToggle }: { title: string; detail: string; value: boolean; onToggle: () => void }) {
  return <div className="cb-toggle-row"><div><b>{title}</b><small>{detail}</small></div><button type="button" className={`cb-switch ${value ? 'on' : ''}`} role="switch" aria-checked={value} aria-label={title} onClick={onToggle}><span /></button></div>;
}

export default function CryptoBubbl() {
  const [range, setRange] = useState<Range>(100);
  const [threshold, setThreshold] = useState('5');
  const [minimum, setMinimum] = useState('100000');
  const [watchPrice, setWatchPrice] = useState(true);
  const [watchLiquidations, setWatchLiquidations] = useState(true);
  const [saved, setSaved] = useState(false);
  const [refreshed, setRefreshed] = useState(false);
  const count = useMemo(() => Math.min(Math.ceil(range / 14), 7), [range]);
  const visibleCoins = coins.slice(0, count);
  const save = () => {
    if (Number(threshold) < 0.1 || Number(threshold) > 100 || Number(minimum) < 1000) return;
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2600);
  };
  return <div className="cb-app">
    <div className="cb-wrap">
      <header className="cb-topbar">
        <div className="cb-brand"><img className="cb-logo" src="/__mockup/images/cryptobubbl-logo.webp" alt="Логотип Crypto Bubbl — робот и криптовалютные монеты" /><div><div className="cb-brand-name">CRYPTO <span>BUBBL</span></div><small>MARKET SIGNALS</small></div></div>
        <div className="cb-top-status"><span className="cb-updated">ОБНОВЛЕНО 14:36:08</span><div className="cb-live-pill"><i /> РЫНОК АКТИВЕН</div></div>
      </header>

      <section className="cb-hero">
        <div><div className="cb-eyebrow">СИГНАЛЫ РЫНКА · В РЕАЛЬНОМ ВРЕМЕНИ</div><h1>Движение рынка.<br /><em>Видно сразу.</em></h1><p>Отслеживайте резкие изменения цен и крупные ликвидации. Только важные сигналы — в приложении и Telegram.</p></div>
        <div className="cb-hero-art"><img src="/__mockup/images/cryptobubbl-logo.webp" alt="" /></div>
      </section>

      <section className="cb-stats" aria-label="Сводка рынка">
        <div className="cb-stat"><div className="cb-stat-label"><Coins size={14} /> Активов в радаре</div><div className="cb-stat-value">{fmt(range)}</div><div className="cb-stat-note">ТОП-{range} ПО КАПИТАЛИЗАЦИИ</div></div>
        <div className="cb-stat"><div className="cb-stat-label"><Bell size={14} /> Сигналов сегодня</div><div className="cb-stat-value">18</div><div className="cb-stat-note">ЗА КАЛЕНДАРНЫЙ ДЕНЬ UTC</div></div>
        <div className="cb-stat"><div className="cb-stat-label"><ShieldCheck size={14} /> Активных правил</div><div className="cb-stat-value">{Number(watchPrice) + Number(watchLiquidations)}</div><div className="cb-stat-note">УСЛОВИЯ МОНИТОРИНГА</div></div>
        <div className="cb-stat"><div className="cb-stat-label"><TrendingUp size={14} /> BTC за 24 часа</div><div className="cb-stat-value"><Change value={2.84} /></div><div className="cb-stat-note">КАПИТАЛИЗАЦИЯ $1,35 ТРЛН</div></div>
      </section>

      <div className="cb-layout">
        <div className="cb-main-col">
          <section className="cb-panel cb-market">
            <div className="cb-panel-head"><div><div className="cb-kicker">ОБЗОР АКТИВОВ</div><h2 className="cb-panel-title">Рынок</h2><p className="cb-subline">{refreshed ? 'только что обновлено' : 'Обновлено в 14:36 · данные за 24 часа'}</p></div><button type="button" className="cb-refresh" aria-label="Обновить рынок" onClick={() => { setRefreshed(true); window.setTimeout(() => setRefreshed(false), 2000); }}><RefreshCw size={15} /></button></div>
            <div className="cb-range"><span className="cb-range-label">РАНГ АКТИВОВ</span><div className="cb-range-buttons" role="group" aria-label="Диапазон ранга">{ranges.map(value => <button type="button" key={value} className={range === value ? 'active' : ''} aria-pressed={range === value} onClick={() => { setRange(value); setSaved(false); }}>{value}</button>)}</div></div>
            <div className="cb-table-wrap"><table className="cb-table"><thead><tr><th>АКТИВ</th><th>ЦЕНА</th><th>24Ч</th><th className="cb-cap-col">КАПИТАЛИЗАЦИЯ</th></tr></thead><tbody>{visibleCoins.map(coin => <tr key={coin.symbol}><td><div className="cb-asset"><span className="cb-rank">{coin.rank}</span><span className={`cb-coin-icon ${coin.tone ?? ''}`}>{coin.mark}</span><span className="cb-asset-name"><b>{coin.name}</b><small>{coin.symbol}</small></span></div></td><td className="cb-mono">{usd(coin.price)}</td><td><Change value={coin.change} /></td><td className="cb-mono cb-cap">{coin.cap}</td></tr>)}</tbody></table></div>
            <div className="cb-market-foot"><span className="cb-foot-live"><i className="cb-dot" /> ДАННЫЕ РЫНКА</span><span>{visibleCoins.length} активов · ранг до {range}</span></div>
          </section>
          <section className="cb-panel cb-feed">
            <div className="cb-feed-heading"><div><div className="cb-kicker">ПОСЛЕДНИЕ СОБЫТИЯ</div><h2 className="cb-panel-title">Лента сигналов</h2></div><span className="cb-feed-count">03 <small>ЗАПИСИ</small></span></div>
            {signals.map((signal, index) => <article className="cb-feed-row" key={`${signal.symbol}-${signal.time}`}>
              <span className={`cb-feed-icon ${signal.type === 'liq' ? 'liq' : ''}`}>{signal.type === 'liq' ? <Activity size={15} /> : <TrendingUp size={15} />}</span>
              <div className="cb-feed-main"><div className="cb-feed-head"><strong>{signal.type === 'liq' ? 'Ликвидация' : signal.symbol} <span style={{ color: '#77897e', fontWeight: 500 }}>{signal.type === 'liq' ? signal.symbol : signal.name}</span></strong><time>{signal.time}</time></div>
                <p>{signal.type === 'price' ? <>{signal.change > 0 ? 'Рост' : 'Падение'} на <b className={signal.change > 0 ? 'cb-positive' : 'cb-negative'}>{signal.change > 0 ? '+' : ''}{fmt(signal.change)}%</b> · {signal.amount}</> : <>{signal.direction} · <b>{signal.amount}</b></>}</p>
                <div className="cb-feed-meta"><span>Ранг #{signal.rank}</span><span className="cb-feed-sent"><Check size={11} /> Telegram</span></div>
              </div>
            </article>)}
            <div className="cb-feed-bottom"><span>Отчёты доступны в Telegram и приложении</span><Send size={13} /></div>
          </section>
        </div>

        <aside className="cb-side-col">
          <section className="cb-panel cb-settings">
            <div className="cb-settings-head"><div><div className="cb-kicker">НАСТРОЙКИ</div><h2 className="cb-panel-title">Порог сигнала</h2></div><span className="cb-settings-mark"><SlidersHorizontal size={16} /></span></div>
            <div className="cb-settings-form">
              <div className="cb-field"><div className="cb-field-top"><label htmlFor="cb-threshold">Изменение цены</label><span className="cb-field-context">за 24 часа</span></div><div className="cb-input-shell"><input id="cb-threshold" type="number" min="0.1" max="100" step="0.1" value={threshold} onChange={e => { setThreshold(e.target.value); setSaved(false); }} /><span>%</span></div><p className="cb-field-help">Сигнал при росте или падении от заданного значения</p></div>
              <div className="cb-field"><div className="cb-field-top"><label htmlFor="cb-minimum">Минимум ликвидации</label><span className="cb-field-context">номинал</span></div><div className="cb-input-shell"><span>$</span><input id="cb-minimum" type="number" min="1000" step="1000" value={minimum} onChange={e => { setMinimum(e.target.value); setSaved(false); }} /><span>USD</span></div><p className="cb-field-help">Учитывать только позиции выше этого уровня</p></div>
              <div className="cb-rule-line" />
              <Toggle title="Движение цены" detail={`Топ-${range} · ±${fmt(Number(threshold) || 0)}%`} value={watchPrice} onToggle={() => { setWatchPrice(!watchPrice); setSaved(false); }} />
              <Toggle title="Крупные ликвидации" detail={`От ${new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(minimum) || 0)} $`} value={watchLiquidations} onToggle={() => { setWatchLiquidations(!watchLiquidations); setSaved(false); }} />
              <button type="button" className="cb-save" disabled={Number(threshold) < .1 || Number(threshold) > 100 || Number(minimum) < 1000} onClick={save}>{saved ? <><Check size={15} /> Сохранено</> : <>Сохранить правила <ArrowDownRight size={14} style={{ transform: 'rotate(-45deg)' }} /></>}</button>
              {saved && <p className="cb-feedback ok" role="status">Настройки обновлены. Сигналы будут приходить по новым правилам.</p>}
              {(Number(threshold) < .1 || Number(threshold) > 100 || Number(minimum) < 1000) && <p className="cb-feedback err" role="alert">Укажите порог от 0,1 до 100% и сумму от $1 000.</p>}
              <p className="cb-settings-updated">Последнее изменение: сегодня, 12:08</p>
            </div>
          </section>
          <section className="cb-telegram">
            <div className="cb-telegram-top"><span className="cb-telegram-icon"><Send size={17} /></span><span className="cb-telegram-state"><i /> ПОДКЛЮЧЁН</span></div>
            <h3>Один сигнал.<br />Два места.</h3>
            <p>Бот получает те же рыночные отчёты, что и приложение.</p>
            <a className="cb-bot" href="https://t.me/cryptobubbl_bot" target="_blank" rel="noreferrer"><Send size={12} /> @cryptobubbl_bot</a>
            <div className="cb-telegram-divider" />
            <div className="cb-telegram-detail"><span><Wifi size={12} /> Telegram-бот</span><b>на связи</b></div>
            <div className="cb-telegram-detail"><span><Activity size={12} /> Mini App</span><b>настроено</b></div>
          </section>
          <div className="cb-trust"><ShieldCheck size={14} /><span>Только рыночные данные и ваши правила.<br />Без лишнего шума.</span></div>
        </aside>
      </div>
      <footer className="cb-footer"><strong>CRYPTO BUBBL <i>·</i> MARKET MONITOR</strong><span>Сигналы могут запаздывать и не являются финансовой рекомендацией.</span></footer>
    </div>
  </div>;
}
