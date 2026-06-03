const SUBREDDITS = ['WingCodes', 'WingDroneCodes'];
const POSTS_PER_SUB = 15;

const NOISE = new Set([
  'WING','FREE','CODE','FROM','WITH','THIS','THAT','HAVE','JUST','WILL','YOUR',
  'THEY','BEEN','HERE','MORE','LIKE','SOME','THAN','ALSO','VERY','WHEN','INTO',
  'OVER','ONLY','FIRST','THERE','THEIR','WHAT','WERE','SAID','EACH','WHICH',
  'ABOUT','WOULD','THESE','OTHER','AFTER','DOES','DELIVERY','DRONE','CODES',
  'USING','BONUS','DEAL','OFFER','PROMO','VALID','UNTIL','SHARE','REFER',
  'CREDIT','HTTPS','HTTP','REDDIT','EDIT','STILL','WORKS','ADDED','DONT',
  'DOES','WORK','JUST','USED','MINE','DIDNT','GREAT','THANKS','THANK',
  'TRIED','BOTH','SAME','GOOD','NEED','POSTED','FOUND','WORTH','ANOTHER',
  'ANYONE','PLEASE','BELOW','ABOVE','NEVER','CHECK','TRIED','AGAIN','THREE',
  'ORDER','MONEY','SAVED','ITEMS','ITEM','GOING','STORE','EVERY','BRAND',
]);

// Extract standalone uppercase codes (letters+digits, 4–16 chars)
function extractCodes(text) {
  const codes = new Set();
  // explicit label pattern: "code: XXXX" or "use XXXX"
  const labeled = /(?:code|promo|use|enter)[:\s]+([A-Z0-9]{4,16})/gi;
  let m;
  while ((m = labeled.exec(text)) !== null) codes.add(m[1].toUpperCase());

  // standalone ALL-CAPS tokens
  const tokens = /\b([A-Z][A-Z0-9]{3,15})\b/g;
  while ((m = tokens.exec(text)) !== null) {
    const t = m[1];
    if (!NOISE.has(t) && /\d/.test(t)) codes.add(t); // must contain a digit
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

async function redditFetch(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'windcodes-tracker/1.0 (vercel)' },
  });
  if (!res.ok) throw new Error(`Reddit ${res.status}: ${url}`);
  return res.json();
}

async function fetchCommentsForPost(subreddit, postId) {
  try {
    const json = await redditFetch(
      `https://www.reddit.com/r/${subreddit}/comments/${postId}.json?limit=200&depth=3`
    );
    // json[1].data.children are top-level comments
    const comments = [];
    function collect(children) {
      for (const { data } of children) {
        if (data.body) comments.push(data.body);
        if (data.replies?.data?.children) collect(data.replies.data.children);
      }
    }
    collect(json[1]?.data?.children ?? []);
    return comments;
  } catch {
    return [];
  }
}

async function processSubreddit(subreddit) {
  const listing = await redditFetch(
    `https://www.reddit.com/r/${subreddit}/new.json?limit=${POSTS_PER_SUB}`
  );
  const posts = listing?.data?.children ?? [];
  const results = [];

  await Promise.all(posts.map(async ({ data: post }) => {
    const comments = await fetchCommentsForPost(subreddit, post.id);
    const allText = [post.title, post.selftext, ...comments].join('\n');

    const codes = extractCodes(allText);
    if (!codes.length) return;

    // Find value: check post text first, then each comment
    const value = extractValue(`${post.title} ${post.selftext}`) ??
      comments.reduce((v, c) => v ?? extractValue(c), null);

    for (const code of codes) {
      results.push({
        id: `${post.id}-${code}`,
        code,
        value,
        title: post.title,
        url: `https://reddit.com${post.permalink}`,
        subreddit,
        createdAt: post.created_utc * 1000,
      });
    }
  }));

  return results;
}

export default async function handler(req, res) {
  try {
    const all = (await Promise.all(SUBREDDITS.map(processSubreddit))).flat();

    // Deduplicate by code, keeping most recent post
    const byCode = new Map();
    for (const item of all) {
      if (!byCode.has(item.code) || item.createdAt > byCode.get(item.code).createdAt) {
        byCode.set(item.code, item);
      }
    }

    const codes = [...byCode.values()].sort((a, b) => b.createdAt - a.createdAt);

    // Cache at Vercel edge for 24 hours, stale-while-revalidate for another 24h
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=86400');
    res.setHeader('Content-Type', 'application/json');
    res.status(200).json({ codes, fetchedAt: Date.now() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
