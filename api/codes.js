const SUBREDDITS = ['WingCodes', 'WingDroneCodes'];
const POSTS_PER_SUB = 8; // keep well under the 10s Vercel timeout
const FETCH_TIMEOUT_MS = 4000;

const NOISE = new Set([
  'WING','FREE','CODE','FROM','WITH','THIS','THAT','HAVE','JUST','WILL','YOUR',
  'THEY','BEEN','HERE','MORE','LIKE','SOME','THAN','ALSO','VERY','WHEN','INTO',
  'OVER','ONLY','FIRST','THERE','THEIR','WHAT','WERE','SAID','EACH','WHICH',
  'ABOUT','WOULD','THESE','OTHER','AFTER','DOES','DELIVERY','DRONE','CODES',
  'USING','BONUS','DEAL','OFFER','PROMO','VALID','UNTIL','SHARE','REFER',
  'CREDIT','HTTPS','HTTP','REDDIT','EDIT','STILL','WORKS','ADDED','DONT',
  'WORK','USED','MINE','DIDNT','GREAT','THANKS','THANK','TRIED','BOTH',
  'SAME','GOOD','NEED','POSTED','FOUND','WORTH','ANOTHER','ANYONE','PLEASE',
  'BELOW','ABOVE','NEVER','CHECK','AGAIN','ORDER','MONEY','SAVED','ITEMS',
  'ITEM','GOING','STORE','EVERY','BRAND','ALREADY','WHERE','THESE',
]);

function extractCodes(text) {
  const codes = new Set();
  // Explicit label: "code: XXXX", "use XXXX", "enter XXXX"
  const labeled = /(?:code|promo|use|enter)[:\s]+([A-Z0-9]{4,16})/gi;
  let m;
  while ((m = labeled.exec(text)) !== null) codes.add(m[1].toUpperCase());
  // Standalone ALL-CAPS token that contains at least one digit
  const tokens = /\b([A-Z][A-Z0-9]{3,15})\b/g;
  while ((m = tokens.exec(text)) !== null) {
    const t = m[1];
    if (!NOISE.has(t) && /\d/.test(t)) codes.add(t);
  }
  return [...codes];
}

function extractValue(text) {
  const m = text.match(/\$(\d+(?:\.\d{1,2})?)|(\d+)\s*%\s*off|\bfree\b/i);
  if (!m) return null;
  if (m[1]) return `$${m[1]}`;
  if (m[2]) return `${m[2]}% off`;
  return 'Free item';
}

async function timedFetch(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'windcodes-tracker/1.0 (vercel)' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Reddit HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function collectComments(children, out = []) {
  for (const { data } of children) {
    if (data.body) out.push(data.body);
    if (data.replies?.data?.children) collectComments(data.replies.data.children, out);
  }
  return out;
}

async function fetchPostWithComments(subreddit, post) {
  try {
    const json = await timedFetch(
      `https://www.reddit.com/r/${subreddit}/comments/${post.id}.json?limit=100&depth=3`
    );
    const comments = collectComments(json[1]?.data?.children ?? []);
    const allText = [post.title, post.selftext, ...comments].join('\n');
    const codes = extractCodes(allText);
    if (!codes.length) return [];

    const value =
      extractValue(`${post.title} ${post.selftext}`) ??
      comments.reduce((v, c) => v ?? extractValue(c), null);

    return codes.map(code => ({
      id: `${post.id}-${code}`,
      code,
      value,
      title: post.title,
      url: `https://reddit.com${post.permalink}`,
      subreddit,
      createdAt: post.created_utc * 1000,
    }));
  } catch {
    return [];
  }
}

async function processSubreddit(subreddit) {
  const listing = await timedFetch(
    `https://www.reddit.com/r/${subreddit}/new.json?limit=${POSTS_PER_SUB}`
  );
  const posts = (listing?.data?.children ?? []).map(c => c.data);
  // Process posts sequentially to avoid hammering Reddit and to stay in time budget
  const results = [];
  for (const post of posts) {
    const items = await fetchPostWithComments(subreddit, post);
    results.push(...items);
  }
  return results;
}

export default async function handler(req, res) {
  try {
    const all = (await Promise.all(SUBREDDITS.map(processSubreddit))).flat();

    const byCode = new Map();
    for (const item of all) {
      if (!byCode.has(item.code) || item.createdAt > byCode.get(item.code).createdAt) {
        byCode.set(item.code, item);
      }
    }

    const codes = [...byCode.values()].sort((a, b) => b.createdAt - a.createdAt);

    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=86400');
    res.status(200).json({ codes, fetchedAt: Date.now() });
  } catch (err) {
    console.error('codes handler error:', err);
    res.status(500).json({ error: err.message ?? String(err) });
  }
}
