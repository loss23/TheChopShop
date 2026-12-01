// Optional: a YouTube Data API key lets Crate digging play the top YouTube result for a record inline.
// Leave it empty to show "Listen on YouTube" links instead. If you add one, restrict it to your site's
// domain (HTTP referrer) in Google Cloud Console. The free quota allows about 100 searches a day.
export const youtubeApiKey='';

// Optional: a Discogs personal access token (discogs.com/settings/developers) used for everyone who
// hasn't saved their own. Anyone can read it from this file, and searches from every visitor count
// against your token's rate limit (60 requests a minute), so most sites should leave this empty and
// let each user paste their own token on the Crate digging page.
export const discogsToken='';
