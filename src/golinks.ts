// Short tagged links for posts, videos, chats and QR codes: deadboard.org/go/<name> opens the
// homepage with ?utm_source=<name>&utm_medium=golink, so Umami can name the source even when the app
// the link was opened from (Telegram, WhatsApp, Discord, the YouTube app, …) hides the referrer.
// `?c=<campaign>` on a link becomes utm_campaign: deadboard.org/go/reddit?c=r-electronics.
// The build writes one small page per name (vite.config.ts); add a name here, then deploy.
// `npm run sources` reports them.

export const GO_LINKS = [
  'telegram', 'whatsapp', 'discord', 'signal', 'email', 'qr',
  'youtube', 'tiktok', 'instagram', 'facebook', 'x', 'threads', 'bluesky', 'mastodon', 'linkedin',
  'reddit', 'hn', 'lobsters', 'github', 'modio', 'itch', 'forum', 'blog', 'newsletter', 'podcast',
  'vk', 'habr', 'pikabu', 'dzen', 'rutube',
  'eevblog', 'hackaday', 'school', 'course', 'friend',
] as const;

/** Link previews in chats and social apps read these tags, so a /go/ link looks like the homepage. */
export interface GoMeta { title: string; description: string; image: string; imageAlt: string }

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The homepage address a /go/ link sends to (without the optional campaign). */
export function goTarget(name: string): string {
  return `/?utm_source=${encodeURIComponent(name)}&utm_medium=golink`;
}

/** The page served at /go/<name>/: forwards at once, adds ?c= as utm_campaign, never indexed. */
export function goPage(name: string, m: GoMeta): string {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`go link name: ${name}`);
  const to = goTarget(name);
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<title>${attr(m.title)}</title>
<meta name="robots" content="noindex" />
<link rel="canonical" href="https://deadboard.org/" />
<meta name="description" content="${attr(m.description)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="DEADBOARD" />
<meta property="og:url" content="https://deadboard.org/" />
<meta property="og:title" content="${attr(m.title)}" />
<meta property="og:description" content="${attr(m.description)}" />
<meta property="og:image" content="${attr(m.image)}" />
<meta property="og:image:alt" content="${attr(m.imageAlt)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="${attr(m.image)}" />
<meta http-equiv="refresh" content="0; url=${to}" />
<script>(function () {
  var c = new URLSearchParams(location.search).get('c');
  location.replace('${to}' + (c && /^[\\w-]{1,40}$/.test(c) ? '&utm_campaign=' + c : '') + location.hash);
})();</script>
</head><body><p><a href="${to}">DEADBOARD</a></p></body></html>
`;
}

/** The preview tags of the homepage, read from index.html. */
export function homeMeta(indexHtml: string): GoMeta {
  const get = (prop: string) => {
    const m = indexHtml.match(new RegExp(`<meta property="${prop}" content="([^"]*)"`));
    if (!m) throw new Error(`index.html has no ${prop}`);
    return m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  };
  return { title: get('og:title'), description: get('og:description'), image: get('og:image'), imageAlt: get('og:image:alt') };
}
