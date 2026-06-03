import { useState, useEffect, useCallback } from 'react';
import './App.css';

const STORAGE_KEY = 'wing-used-codes';

function useUsedCodes() {
  const [used, setUsed] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
    } catch {
      return new Set();
    }
  });

  const toggle = useCallback((code) => {
    setUsed(prev => {
      const next = new Set(prev);
      next.has(code) ? next.delete(code) : next.add(code);
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);

  return [used, toggle];
}

function CodeCard({ item, isUsed, onToggle }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard.writeText(item.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={`card ${isUsed ? 'card--used' : ''}`}>
      <div className="card-header">
        <span className="code">{item.code}</span>
        {item.value && <span className="value-badge">{item.value}</span>}
      </div>
      <p className="card-title">
        <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
      </p>
      <div className="card-footer">
        <span className="subreddit">r/{item.subreddit}</span>
        <span className="date">{new Date(item.createdAt).toLocaleDateString()}</span>
        <div className="card-actions">
          <button className="btn-copy" onClick={copy}>
            {copied ? 'Copied!' : 'Copy'}
          </button>
          <button
            className={`btn-used ${isUsed ? 'btn-used--active' : ''}`}
            onClick={() => onToggle(item.code)}
          >
            {isUsed ? 'Used' : 'Mark used'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(null);
  const [filter, setFilter] = useState('all'); // 'all' | 'unused' | 'used'
  const [search, setSearch] = useState('');
  const [used, toggleUsed] = useUsedCodes();

  const fetchCodes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/codes');
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const data = await res.json();
      setCodes(data.codes);
      setFetchedAt(data.fetchedAt);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchCodes(); }, [fetchCodes]);

  const visible = codes.filter(item => {
    if (filter === 'unused' && used.has(item.code)) return false;
    if (filter === 'used' && !used.has(item.code)) return false;
    if (search && !item.code.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const unusedCount = codes.filter(c => !used.has(c.code)).length;

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-top">
          <div>
            <h1>Wing Codes</h1>
            <p className="subtitle">Scraped from r/WingCodes &amp; r/WingDroneCodes</p>
          </div>
          <button className="btn-refresh" onClick={fetchCodes} disabled={loading}>
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
        {fetchedAt && (
          <p className="fetched-at">
            Last fetched: {new Date(fetchedAt).toLocaleTimeString()} &mdash;{' '}
            <strong>{unusedCount}</strong> unused / <strong>{codes.length}</strong> total
          </p>
        )}
      </header>

      <div className="controls">
        <input
          className="search"
          type="text"
          placeholder="Search codes..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="filter-tabs">
          {['all', 'unused', 'used'].map(f => (
            <button
              key={f}
              className={`tab ${filter === f ? 'tab--active' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error">Error: {error}</div>}

      {loading && codes.length === 0 ? (
        <div className="spinner-wrap"><div className="spinner" /></div>
      ) : visible.length === 0 ? (
        <p className="empty">No codes found.</p>
      ) : (
        <div className="grid">
          {visible.map(item => (
            <CodeCard
              key={item.id}
              item={item}
              isUsed={used.has(item.code)}
              onToggle={toggleUsed}
            />
          ))}
        </div>
      )}
    </div>
  );
}
