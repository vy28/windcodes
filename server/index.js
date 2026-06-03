const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
app.use(cors());

const SUBREDDITS = ['WingCodes', 'WingDroneCodes'];
const PAGES = 3; // fetch up to 3 pages (75 posts) per subreddit

// Regex patterns to extract promo codes and values from Reddit posts
const CODE_PATTERNS = [
  // explicit "code: XXXX" or "promo: XXXX"
  /(?:promo\s*code|referral\s*code|code)[:\s]+([A-Z0-9]{4,20})/gi,
  // standalone ALL_CAPS alphanumeric 5–15 chars (common promo code format)
  /\b([A-Z][A-Z0-9]{4,14})\b/g,
];

const VALUE_PATTERN = /\$(\d+(?:\.\d{1,2})?)|(\d+)%\s*off|\bfree\b/gi;

function extractCodes(text) {
  const codes = new Set();
  for (const pattern of CODE_PATTERNS) {
    pattern.lastIndex = 0;
    let m;
    while ((m = pattern.exec(text)) !== null) {
      const code = m[1] || m[0];
      if (code && code.length >= 4) codes.add(code.toUpperCase());
    }
  }
  // Filter out common English words / Reddit noise
  const noise = new Set([
    'WING', 'FREE', 'CODE', 'FROM', 'WITH', 'THIS', 'THAT', 'HAVE', 'JUST',
    'WILL', 'YOUR', 'THEY', 'BEEN', 'HERE', 'MORE', 'LIKE', 'SOME', 'THAN',
    'ALSO', 'VERY', 'WHEN', 'INTO', 'OVER', 'ONLY', 'FIRST', 'THERE', 'THEIR',
    'WHAT', 'WERE', 'SAID', 'EACH', 'WHICH', 'ABOUT', 'WOULD', 'THESE', 'OTHER',
    'AFTER', 'DOES', 'DELIVERY', 'DRONE', 'CODES', 'USING', 'BONUS', 'DEAL',
    'OFFER', 'PROMO', 'VALID', 'UNTIL', 'SHARE', 'REFER', 'CREDIT',
  ]);
  return [...codes].filter(c => !noise.has(c));
}

function extractValue(text) {
  VALUE_PATTERN.lastIndex = 0;
  const m = VALUE_PATTERN.exec(text);
  if (!m) return null;
  if (m[1]) return `$${m[1]}`;
  if (m[2]) return `${m[2]}% off`;
  return 'Free item';
}

async function fetchSubreddit(subreddit) {
  const posts = [];
  let after = null;

  for (let page = 0; page < PAGES; page++) {
    const url = `https://www.reddit.com/r/${subreddit}/new.json?limit=25${after ? `&after=${after}` : ''}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'windcodes-tracker/1.0' },
      });
      if (!res.ok) break;
      const json = await res.json();
      const children = json?.data?.children ?? [];
      for (const { data } of children) {
        const fullText = `${data.title} ${data.selftext || ''}`;
        const codes = extractCodes(fullText);
        if (codes.length === 0) continue;
        for (const code of codes) {
          posts.push({
            id: `${data.id}-${code}`,
            code,
            value: extractValue(fullText),
            title: data.title,
            url: `https://reddit.com${data.permalink}`,
            subreddit,
            createdAt: data.created_utc * 1000,
          });
        }
      }
      after = json?.data?.after;
      if (!after) break;
    } catch (err) {
      console.error(`Error fetching r/${subreddit}:`, err.message);
      break;
    }
  }

  return posts;
}

app.get('/api/codes', async (req, res) => {
  try {
    const results = await Promise.all(SUBREDDITS.map(fetchSubreddit));
    const all = results.flat();

    // Deduplicate by code, keeping most recent
    const byCode = new Map();
    for (const item of all) {
      if (!byCode.has(item.code) || item.createdAt > byCode.get(item.code).createdAt) {
        byCode.set(item.code, item);
      }
    }

    const codes = [...byCode.values()].sort((a, b) => b.createdAt - a.createdAt);
    res.json({ codes, fetchedAt: Date.now() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = 3001;
app.listen(PORT, () => console.log(`API server running on http://localhost:${PORT}`));
